'use strict';

/**
 * src/strategies/scalping.strategy.js
 * Nahouri Bot v6.0 — Stratégie Scalping IA
 *
 * Principe :
 * - Trades courts (5-30 minutes) sur bougies 5m
 * - Signal basé sur RSI + EMA croisée + Volume
 * - SL serré 2%, TP 3%
 * - Max 1 trade toutes les 30 minutes
 * - Max 3 positions simultanées
 */

const logger = require('../utils/logger');
const { db } = require('../storage/database');
const { openTrade } = require('../services/trade.service');

const SCALP_INTERVAL_MIN = 30; // Minutes entre deux scalps
const MAX_POSITIONS      = 3;  // Positions simultanées max
const SL_PCT             = 2;  // Stop Loss 2%
const TP_PCT             = 3;  // Take Profit 3%
const RSI_OVERSOLD       = 32; // Seuil RSI oversold
const RSI_OVERBOUGHT     = 68; // Seuil RSI overbought
const MIN_VOLUME_RATIO   = 1.5; // Volume > 1.5x la moyenne

// ─── Exécuter une itération Scalping ─────────────────────────────────────────
async function runScalping(client, user, amount) {
  const { telegramId, activeSymbol, lastScalpAt } = user;
  const symbol = activeSymbol || 'BTC/USDT';

  try {
    // Vérifier l'intervalle minimum
    if (!_isScalpDue(lastScalpAt)) {
      logger.debug(`[Scalping] User=${telegramId} | Attente ${_nextScalpIn(lastScalpAt)} min`);
      return { action: 'wait' };
    }

    // Vérifier le nombre de positions ouvertes
    const openPositions = await _countOpenPositions(telegramId, 'scalping');
    if (openPositions >= MAX_POSITIONS) {
      logger.debug(`[Scalping] User=${telegramId} | Max positions atteint (${openPositions})`);
      return { action: 'skip', reason: 'max_positions' };
    }

    // Récupérer les bougies 5 minutes (50 bougies)
    const candles = await client.getOHLCV(symbol, '5m', 50);
    if (!candles || candles.length < 20) {
      return { action: 'skip', reason: 'insufficient_candles' };
    }

    // Analyser le signal
    const signal = _analyzeScalpSignal(candles);
    logger.debug(`[Scalping] Signal | User=${telegramId} | RSI=${signal.rsi?.toFixed(1)} | Direction=${signal.direction} | Force=${signal.force}`);

    if (!signal.shouldTrade) {
      return { action: 'wait', reason: 'no_signal', signal };
    }

    // Prix et quantité
    const price = candles[candles.length - 1][4]; // Close de la dernière bougie
    const balance = await client.getBalance();
    const available = balance?.free || 0;

    if (available < amount * 0.3) {
      return { action: 'skip', reason: 'insufficient_balance' };
    }

    const actualAmount = Math.min(amount, available * 0.3); // Max 30% du solde par scalp
    const qty = parseFloat((actualAmount / price).toFixed(8));
    if (qty <= 0) return { action: 'skip', reason: 'qty_too_small' };

    // Passer l'ordre
    logger.info(`[Scalping] ✅ Signal BUY | User=${telegramId} | ${symbol} @ ${price} | RSI=${signal.rsi?.toFixed(1)} | Force=${signal.force}%`);
    const order = await client.createOrder(symbol, 'buy', qty);
    if (!order) return { action: 'error', reason: 'order_failed' };

    const sl = parseFloat((price * (1 - SL_PCT / 100)).toFixed(8));
    const tp = parseFloat((price * (1 + TP_PCT / 100)).toFixed(8));

    const trade = await openTrade(telegramId, {
      symbol, side: 'buy', strategy: 'scalping',
      amount: actualAmount, entryPrice: price,
      stopLoss: sl, takeProfit: tp,
      orderId: order.id,
    });

    await db.collection('users').doc(String(telegramId)).update({
      lastScalpAt: new Date().toISOString(),
      updatedAt:   Date.now(),
    });

    return {
      action:  'bought',
      tradeId: trade?.id,
      symbol, qty, price,
      amount:  actualAmount,
      sl, tp,
      signal:  { rsi: signal.rsi, force: signal.force },
    };

  } catch (err) {
    logger.error(`[Scalping] runScalping User=${telegramId}: ${err.message}`);
    return { action: 'error', reason: err.message };
  }
}

// ─── Analyse technique Scalping ───────────────────────────────────────────────
function _analyzeScalpSignal(candles) {
  const closes  = candles.map(c => c[4]);
  const volumes = candles.map(c => c[5]);
  const highs   = candles.map(c => c[2]);
  const lows    = candles.map(c => c[3]);

  // RSI 14
  const rsi = _calcRSI(closes, 14);

  // EMA 9 et EMA 21
  const ema9  = _calcEMA(closes, 9);
  const ema21 = _calcEMA(closes, 21);

  // Volume ratio (volume actuel vs moyenne 20 bougies)
  const avgVolume = volumes.slice(-20, -1).reduce((a, b) => a + b, 0) / 19;
  const curVolume = volumes[volumes.length - 1];
  const volumeRatio = avgVolume > 0 ? curVolume / avgVolume : 1;

  // Momentum bougie actuelle
  const lastClose = closes[closes.length - 1];
  const prevClose = closes[closes.length - 2];
  const candleMomentum = ((lastClose - prevClose) / prevClose) * 100;

  // Bollinger Bands simplifié
  const sma20   = closes.slice(-20).reduce((a, b) => a + b) / 20;
  const stdDev  = Math.sqrt(closes.slice(-20).map(c => Math.pow(c - sma20, 2)).reduce((a, b) => a + b) / 20);
  const lowerBB = sma20 - 2 * stdDev;
  const nearLowerBB = lastClose < lowerBB * 1.01;

  // Signal BUY
  const rsiOversold  = rsi < RSI_OVERSOLD;
  const emaGoldenCross = ema9 > ema21;
  const highVolume   = volumeRatio >= MIN_VOLUME_RATIO;
  const positiveMomentum = candleMomentum > 0;

  let shouldTrade = false;
  let force       = 0;

  if (rsiOversold && emaGoldenCross && highVolume) {
    shouldTrade = true;
    force = 85;
  } else if (rsiOversold && nearLowerBB && positiveMomentum) {
    shouldTrade = true;
    force = 70;
  } else if (rsiOversold && emaGoldenCross) {
    shouldTrade = true;
    force = 60;
  } else if (rsiOversold && highVolume) {
    shouldTrade = true;
    force = 55;
  }

  return {
    shouldTrade,
    direction:   shouldTrade ? 'BUY' : null,
    rsi,
    ema9,
    ema21,
    volumeRatio: parseFloat(volumeRatio.toFixed(2)),
    force,
    nearLowerBB,
  };
}

// ─── RSI ────────────────────────────────────────────────────────────────────
function _calcRSI(closes, period = 14) {
  if (closes.length < period + 1) return 50;
  let gains = 0, losses = 0;
  for (let i = closes.length - period; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff > 0) gains += diff;
    else losses += Math.abs(diff);
  }
  const avgGain = gains / period;
  const avgLoss = losses / period;
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return parseFloat((100 - (100 / (1 + rs))).toFixed(2));
}

// ─── EMA ────────────────────────────────────────────────────────────────────
function _calcEMA(closes, period) {
  if (closes.length < period) return closes[closes.length - 1];
  const k   = 2 / (period + 1);
  let   ema = closes.slice(0, period).reduce((a, b) => a + b) / period;
  for (let i = period; i < closes.length; i++) {
    ema = closes[i] * k + ema * (1 - k);
  }
  return parseFloat(ema.toFixed(8));
}

// ─── Helpers ─────────────────────────────────────────────────────────────────
function _isScalpDue(lastScalpAt) {
  if (!lastScalpAt) return true;
  const interval = SCALP_INTERVAL_MIN * 60 * 1000;
  return Date.now() - new Date(lastScalpAt).getTime() >= interval;
}

function _nextScalpIn(lastScalpAt) {
  if (!lastScalpAt) return 0;
  const interval  = SCALP_INTERVAL_MIN * 60 * 1000;
  const remaining = interval - (Date.now() - new Date(lastScalpAt).getTime());
  return Math.max(0, Math.round(remaining / 60000));
}

async function _countOpenPositions(telegramId, strategy) {
  try {
    const snap = await db.collection('trades')
      .where('userId',   '==', String(telegramId))
      .where('strategy', '==', strategy)
      .where('status',   '==', 'open')
      .get();
    return snap.size;
  } catch (_) { return 0; }
}

module.exports = { runScalping, _analyzeScalpSignal };