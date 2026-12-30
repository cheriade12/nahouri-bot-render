'use strict';

/**
 * src/strategies/swing.strategy.js
 * Nahouri Bot v6.0 — Stratégie Swing Trading
 *
 * Principe :
 * - Positions 1-7 jours sur tendances lourdes
 * - Signal basé sur bougies 4h : EMA 20/50 + RSI + MACD
 * - SL 8%, TP 20% (ratio risk/reward 1:2.5)
 * - Max 1 trade par jour, force signal minimum 65%
 * - Max 2 positions simultanées
 */

const logger = require('../utils/logger');
const { db } = require('../storage/database');
const { openTrade } = require('../services/trade.service');

const SWING_INTERVAL_HOURS = 24;
const MAX_POSITIONS        = 2;
const SL_PCT               = 8;
const TP_PCT               = 20;
const MIN_SIGNAL_FORCE     = 65;

// ─── Exécuter une itération Swing ────────────────────────────────────────────
async function runSwing(client, user, amount) {
  const { telegramId, activeSymbol, lastSwingAt, stopLoss, takeProfit } = user;
  const symbol = activeSymbol || 'BTC/USDT';

  try {
    // Vérifier l'intervalle minimum
    if (!_isSwingDue(lastSwingAt)) {
      logger.debug(`[Swing] User=${telegramId} | Prochain swing dans ${_nextSwingIn(lastSwingAt)}h`);
      return { action: 'wait' };
    }

    // Max 2 positions simultanées
    const openPositions = await _countOpenPositions(telegramId, 'swing');
    if (openPositions >= MAX_POSITIONS) {
      return { action: 'skip', reason: 'max_positions' };
    }

    // Bougies 4h (100 bougies = ~16 jours)
    const candles4h = await client.getOHLCV(symbol, '4h', 100);
    if (!candles4h || candles4h.length < 50) {
      return { action: 'skip', reason: 'insufficient_candles' };
    }

    // Analyser le signal
    const signal = _analyzeSwingSignal(candles4h);
    logger.debug(`[Swing] Signal | User=${telegramId} | RSI=${signal.rsi?.toFixed(1)} | MACD=${signal.macdSignal} | Force=${signal.force}%`);

    if (!signal.shouldTrade || signal.force < MIN_SIGNAL_FORCE) {
      return { action: 'wait', reason: 'signal_too_weak', force: signal.force };
    }

    // Vérifier confirmation sur 1h
    const candles1h = await client.getOHLCV(symbol, '1h', 50);
    const confirm   = candles1h && candles1h.length >= 20
      ? _confirmSignal(candles1h)
      : { confirmed: true };

    if (!confirm.confirmed) {
      return { action: 'wait', reason: 'no_confirmation' };
    }

    const price   = candles4h[candles4h.length - 1][4];
    const balance = await client.getBalance();
    const available = balance?.free || 0;

    if (available < amount * 0.5) {
      return { action: 'skip', reason: 'insufficient_balance' };
    }

    const actualAmount = Math.min(amount, available * 0.5); // Max 50% du solde
    const qty = parseFloat((actualAmount / price).toFixed(8));
    if (qty <= 0) return { action: 'skip', reason: 'qty_too_small' };

    const slPct = stopLoss  || SL_PCT;
    const tpPct = takeProfit || TP_PCT;
    const sl    = parseFloat((price * (1 - slPct / 100)).toFixed(8));
    const tp    = parseFloat((price * (1 + tpPct / 100)).toFixed(8));

    logger.info(`[Swing] ✅ Signal BUY | User=${telegramId} | ${symbol} @ ${price} | RSI=${signal.rsi?.toFixed(1)} | Force=${signal.force}% | MACD=${signal.macdSignal}`);

    const order = await client.createOrder(symbol, 'buy', qty);
    if (!order) return { action: 'error', reason: 'order_failed' };

    const trade = await openTrade(telegramId, {
      symbol, side: 'buy', strategy: 'swing',
      amount: actualAmount, entryPrice: price,
      stopLoss: sl, takeProfit: tp,
      orderId: order.id,
    });

    await db.collection('users').doc(String(telegramId)).update({
      lastSwingAt: new Date().toISOString(),
      updatedAt:   Date.now(),
    });

    return {
      action: 'bought',
      tradeId: trade?.id,
      symbol, qty, price,
      amount: actualAmount,
      sl, tp,
      signal: { rsi: signal.rsi, force: signal.force, macd: signal.macdSignal },
    };

  } catch (err) {
    logger.error(`[Swing] runSwing User=${telegramId}: ${err.message}`);
    return { action: 'error', reason: err.message };
  }
}

// ─── Analyse technique Swing ──────────────────────────────────────────────────
function _analyzeSwingSignal(candles) {
  const closes = candles.map(c => c[4]);
  const highs  = candles.map(c => c[2]);
  const lows   = candles.map(c => c[3]);

  const rsi   = _calcRSI(closes, 14);
  const ema20 = _calcEMA(closes, 20);
  const ema50 = _calcEMA(closes, 50);
  const { macd, signal: macdSignal, histogram } = _calcMACD(closes);

  // Support/Résistance simplifié
  const recentLows  = lows.slice(-20);
  const recentHighs = highs.slice(-20);
  const support     = Math.min(...recentLows);
  const resistance  = Math.max(...recentHighs);
  const lastClose   = closes[closes.length - 1];

  // Tendance haussière
  const uptrend      = ema20 > ema50;
  const priceAboveEMA = lastClose > ema20;
  const rsiHealthy   = rsi > 40 && rsi < 65;
  const rsiOversold  = rsi < 38;
  const macdBullish  = histogram > 0 && macd > macdSignal;

  // Rebond sur support
  const nearSupport = lastClose < support * 1.03;

  let shouldTrade = false;
  let force       = 0;

  if (uptrend && macdBullish && rsiHealthy) {
    shouldTrade = true;
    force = 75;
  } else if (uptrend && macdBullish && priceAboveEMA) {
    shouldTrade = true;
    force = 70;
  } else if (rsiOversold && nearSupport && macdBullish) {
    shouldTrade = true;
    force = 80;
  } else if (rsiOversold && uptrend) {
    shouldTrade = true;
    force = 65;
  }

  return {
    shouldTrade,
    direction:   shouldTrade ? 'BUY' : null,
    rsi, ema20, ema50,
    macd:        parseFloat(macd.toFixed(6)),
    macdSignal:  histogram > 0 ? 'BULLISH' : 'BEARISH',
    histogram:   parseFloat(histogram.toFixed(6)),
    force,
    support:     parseFloat(support.toFixed(6)),
    resistance:  parseFloat(resistance.toFixed(6)),
  };
}

// ─── Confirmation sur 1h ──────────────────────────────────────────────────────
function _confirmSignal(candles1h) {
  const closes = candles1h.map(c => c[4]);
  const rsi    = _calcRSI(closes, 14);
  const ema9   = _calcEMA(closes, 9);
  const ema21  = _calcEMA(closes, 21);
  const lastClose = closes[closes.length - 1];

  const confirmed = ema9 > ema21 && lastClose > ema9 && rsi > 35;
  return { confirmed, rsi, ema9, ema21 };
}

// ─── Indicateurs techniques ───────────────────────────────────────────────────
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
  return parseFloat((100 - (100 / (1 + avgGain / avgLoss))).toFixed(2));
}

function _calcEMA(closes, period) {
  if (closes.length < period) return closes[closes.length - 1];
  const k   = 2 / (period + 1);
  let   ema = closes.slice(0, period).reduce((a, b) => a + b) / period;
  for (let i = period; i < closes.length; i++) {
    ema = closes[i] * k + ema * (1 - k);
  }
  return ema;
}

function _calcMACD(closes, fast = 12, slow = 26, signal = 9) {
  const emaFast = _calcEMA(closes, fast);
  const emaSlow = _calcEMA(closes, slow);
  const macd    = emaFast - emaSlow;

  // Signal MACD (EMA du MACD)
  const macdValues = [];
  for (let i = slow; i < closes.length; i++) {
    const ef = _calcEMA(closes.slice(0, i + 1), fast);
    const es = _calcEMA(closes.slice(0, i + 1), slow);
    macdValues.push(ef - es);
  }
  const signalLine  = macdValues.length >= signal ? _calcEMA(macdValues, signal) : 0;
  const histogram   = macd - signalLine;

  return { macd, signal: signalLine, histogram };
}

// ─── Helpers ─────────────────────────────────────────────────────────────────
function _isSwingDue(lastSwingAt) {
  if (!lastSwingAt) return true;
  const interval = SWING_INTERVAL_HOURS * 60 * 60 * 1000;
  return Date.now() - new Date(lastSwingAt).getTime() >= interval;
}

function _nextSwingIn(lastSwingAt) {
  if (!lastSwingAt) return 0;
  const interval  = SWING_INTERVAL_HOURS * 60 * 60 * 1000;
  const remaining = interval - (Date.now() - new Date(lastSwingAt).getTime());
  return Math.max(0, Math.round(remaining / 3600000));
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

module.exports = { runSwing, _analyzeSwingSignal };