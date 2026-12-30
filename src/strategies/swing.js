// ============================================================
// src/strategies/swing.js — Nahouri Bot v5.0
// Swing Trading multi-timeframe 4H + 1D + DeepSeek
// CommonJS UNIQUEMENT
// ============================================================

'use strict';

const axios  = require('axios');
const logger = require('../utils/logger');
const db     = require('../storage/database');
const config = require('../config');

// ─── Configuration ─────────────────────────────────────────────────────────
const SWING_CONFIG = {
  timeframes:      ['4h', '1d'],
  profitTarget:    0.05,    // 5% TP
  stopLoss:        0.025,   // 2.5% SL
  maxDuration:     7 * 24 * 60 * 60 * 1000, // 7 jours max en ms
  minVolume:       500000,  // Volume moyen min USDT
  rsiOverbought:   65,
  rsiOversold:     35,
  minConfidence:   60,
  pairs: [
    'BTC/USDT', 'ETH/USDT', 'BNB/USDT',
    'SOL/USDT', 'XRP/USDT', 'ADA/USDT',
    'AVAX/USDT', 'DOT/USDT',
  ],
};

// ─── Helpers techniques ────────────────────────────────────────────────────

function calcEMA(prices, period) {
  if (!prices || prices.length < period) return null;
  const k = 2 / (period + 1);
  let ema = prices.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (let i = period; i < prices.length; i++) {
    ema = prices[i] * k + ema * (1 - k);
  }
  return ema;
}

function calcRSI(closes, period = 14) {
  if (!closes || closes.length < period + 1) return null;
  let gains = 0, losses = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gains += diff; else losses -= diff;
  }
  let avgGain = gains / period;
  let avgLoss = losses / period;
  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    avgGain = (avgGain * (period - 1) + Math.max(diff, 0)) / period;
    avgLoss = (avgLoss * (period - 1) + Math.max(-diff, 0)) / period;
  }
  if (avgLoss === 0) return 100;
  return 100 - 100 / (1 + avgGain / avgLoss);
}

function calcBollingerBands(closes, period = 20, stdDev = 2) {
  if (!closes || closes.length < period) return null;
  const slice = closes.slice(-period);
  const mean  = slice.reduce((a, b) => a + b, 0) / period;
  const variance = slice.reduce((sum, v) => sum + Math.pow(v - mean, 2), 0) / period;
  const std = Math.sqrt(variance);
  return {
    upper: mean + stdDev * std,
    middle: mean,
    lower:  mean - stdDev * std,
    bandwidth: (2 * stdDev * std) / mean,
  };
}

function calcADX(ohlcv, period = 14) {
  if (!ohlcv || ohlcv.length < period + 2) return null;
  const highs  = ohlcv.map(c => c[2]);
  const lows   = ohlcv.map(c => c[3]);
  const closes = ohlcv.map(c => c[4]);
  const trList = [], dmPlus = [], dmMinus = [];

  for (let i = 1; i < ohlcv.length; i++) {
    const high  = highs[i], low = lows[i], prevClose = closes[i - 1];
    const prevHigh = highs[i - 1], prevLow = lows[i - 1];
    trList.push(Math.max(high - low, Math.abs(high - prevClose), Math.abs(low - prevClose)));
    const upMove   = high - prevHigh;
    const downMove = prevLow - low;
    dmPlus.push(upMove > downMove && upMove > 0 ? upMove : 0);
    dmMinus.push(downMove > upMove && downMove > 0 ? downMove : 0);
  }

  const smoothTR  = trList.slice(0, period).reduce((a, b) => a + b, 0);
  const smoothDMP = dmPlus.slice(0, period).reduce((a, b) => a + b, 0);
  const smoothDMM = dmMinus.slice(0, period).reduce((a, b) => a + b, 0);

  const diPlus  = smoothTR > 0 ? (smoothDMP / smoothTR) * 100 : 0;
  const diMinus = smoothTR > 0 ? (smoothDMM / smoothTR) * 100 : 0;
  const dx      = diPlus + diMinus > 0
    ? (Math.abs(diPlus - diMinus) / (diPlus + diMinus)) * 100
    : 0;

  return { adx: dx, diPlus, diMinus };
}

function calcAvgVolume(candles, periods = 10) {
  if (!candles || candles.length < periods) return 0;
  return candles.slice(-periods).reduce((sum, c) => sum + (c[5] || 0), 0) / periods;
}

// ─── Analyse multi-timeframe ───────────────────────────────────────────────
async function analyzeTimeframe(exchange, symbol, timeframe) {
  try {
    const ohlcv = await exchange.fetchOHLCV(symbol, timeframe, undefined, 100);
    if (!ohlcv || ohlcv.length < 30) return null;

    const closes  = ohlcv.map(c => c[4]);
    const price   = closes[closes.length - 1];
    const rsi     = calcRSI(closes);
    const ema50   = calcEMA(closes, 50);
    const ema200  = calcEMA(closes, Math.min(200, closes.length - 1));
    const bb      = calcBollingerBands(closes);
    const adx     = calcADX(ohlcv);
    const volume  = calcAvgVolume(ohlcv);

    if (!rsi || !ema50) return null;

    // Tendance principale
    const trend = ema200
      ? (price > ema200 ? 'bullish' : 'bearish')
      : (price > ema50  ? 'bullish' : 'bearish');

    // Signal de la bougie actuelle
    const lastCandle  = ohlcv[ohlcv.length - 1];
    const prevCandle  = ohlcv[ohlcv.length - 2];
    const bullCandle  = lastCandle[4] > lastCandle[1]; // close > open
    const engulfing   = bullCandle
      ? (lastCandle[4] > prevCandle[1] && lastCandle[1] < prevCandle[4])
      : (lastCandle[4] < prevCandle[1] && lastCandle[1] > prevCandle[4]);

    return {
      timeframe, price, rsi, ema50, ema200, bb, adx, volume,
      trend, bullCandle, engulfing,
    };
  } catch (err) {
    logger.error(`[Swing] analyzeTimeframe(${symbol}, ${timeframe}): ${err.message}`);
    return null;
  }
}

// ─── Analyse DeepSeek Swing ────────────────────────────────────────────────
async function deepSeekSwingAnalysis(symbol, tf4h, tf1d) {
  // Score local
  let bullScore = 0;
  let bearScore = 0;

  // Tendance 1D (poids fort)
  if (tf1d) {
    if (tf1d.trend === 'bullish') bullScore += 25;
    else                         bearScore += 25;
    if (tf1d.rsi < SWING_CONFIG.rsiOversold)   bullScore += 20;
    if (tf1d.rsi > SWING_CONFIG.rsiOverbought) bearScore += 20;
    if (tf1d.adx && tf1d.adx.adx > 25) {
      if (tf1d.adx.diPlus > tf1d.adx.diMinus) bullScore += 15;
      else                                     bearScore += 15;
    }
    if (tf1d.bb) {
      if (tf1d.price < tf1d.bb.lower)  bullScore += 10;
      if (tf1d.price > tf1d.bb.upper)  bearScore += 10;
    }
  }

  // Confirmation 4H (poids secondaire)
  if (tf4h) {
    if (tf4h.trend === 'bullish') bullScore += 15;
    else                         bearScore += 15;
    if (tf4h.rsi < SWING_CONFIG.rsiOversold)   bullScore += 10;
    if (tf4h.rsi > SWING_CONFIG.rsiOverbought) bearScore += 10;
    if (tf4h.engulfing && tf4h.bullCandle)  bullScore += 10;
    if (tf4h.engulfing && !tf4h.bullCandle) bearScore += 10;
  }

  // DeepSeek IA si clé disponible
  const deepseekKey = config.env.DEEPSEEK_API_KEY;
  if (deepseekKey && tf4h && tf1d) {
    try {
      const prompt = [
        `Analyse swing trading pour ${symbol} (horizon 1-7 jours).`,
        `Timeframe 4H : tendance=${tf4h.trend}, RSI=${tf4h.rsi ? tf4h.rsi.toFixed(1) : 'N/A'}, ADX=${tf4h.adx ? tf4h.adx.adx.toFixed(1) : 'N/A'}`,
        `Timeframe 1D : tendance=${tf1d.trend}, RSI=${tf1d.rsi ? tf1d.rsi.toFixed(1) : 'N/A'}, ADX=${tf1d.adx ? tf1d.adx.adx.toFixed(1) : 'N/A'}`,
        `Prix actuel : ${tf4h.price}`,
        ``,
        `Réponds UNIQUEMENT en JSON strict sans markdown :`,
        `{"signal":"BUY|SELL|NEUTRAL","confidence":0-100,"horizon":"1-7 jours","reason":"courte raison en français"}`,
      ].join('\n');

      const response = await axios.post(
        'https://api.deepseek.com/v1/chat/completions',
        {
          model:      'deepseek-chat',
          max_tokens: 120,
          messages:   [{ role: 'user', content: prompt }],
        },
        {
          headers: {
            'Authorization': `Bearer ${deepseekKey}`,
            'Content-Type':  'application/json',
          },
          timeout: 6000,
        }
      );

      const raw  = response.data.choices[0].message.content.trim();
      const json = JSON.parse(raw.replace(/```json|```/g, '').trim());

      if (['BUY', 'SELL', 'NEUTRAL'].includes(json.signal)) {
        const aiBoost = json.signal === 'BUY'  ?  json.confidence * 0.5
                      : json.signal === 'SELL' ? -json.confidence * 0.5
                      : 0;
        bullScore += aiBoost > 0 ?  aiBoost : 0;
        bearScore += aiBoost < 0 ? -aiBoost : 0;
        logger.info(`[Swing] DeepSeek ${symbol}: ${json.signal} (${json.confidence}%) — ${json.reason}`);
      }
    } catch (err) {
      logger.warn(`[Swing] DeepSeek indisponible (${err.message}) — score local utilisé`);
    }
  }

  const totalScore = bullScore + bearScore;
  const confidence = totalScore > 0 ? Math.round(Math.max(bullScore, bearScore) / totalScore * 100) : 0;
  const signal     = bullScore > bearScore + 15 ? 'BUY'
                   : bearScore > bullScore + 15 ? 'SELL'
                   : 'NEUTRAL';

  return { signal, confidence, bullScore, bearScore };
}

// ─── Signal swing principal ────────────────────────────────────────────────
async function getSwingSignal(exchange, symbol) {
  try {
    const [tf4h, tf1d] = await Promise.all([
      analyzeTimeframe(exchange, symbol, '4h'),
      analyzeTimeframe(exchange, symbol, '1d'),
    ]);

    if (!tf4h && !tf1d) return null;

    const ref   = tf4h || tf1d;
    const price = ref.price;

    // Filtre volume
    if (ref.volume < SWING_CONFIG.minVolume) {
      logger.debug(`[Swing] ${symbol} — volume insuffisant (${ref.volume.toFixed(0)})`);
      return null;
    }

    const ai = await deepSeekSwingAnalysis(symbol, tf4h, tf1d);

    if (ai.signal === 'NEUTRAL' || ai.confidence < SWING_CONFIG.minConfidence) return null;

    const tp = ai.signal === 'BUY'
      ? price * (1 + SWING_CONFIG.profitTarget)
      : price * (1 - SWING_CONFIG.profitTarget);

    const sl = ai.signal === 'BUY'
      ? price * (1 - SWING_CONFIG.stopLoss)
      : price * (1 + SWING_CONFIG.stopLoss);

    return {
      symbol,
      side:        ai.signal,
      price,
      tp,
      sl,
      confidence:  ai.confidence,
      trend4h:     tf4h ? tf4h.trend : null,
      trend1d:     tf1d ? tf1d.trend : null,
      rsi4h:       tf4h && tf4h.rsi ? parseFloat(tf4h.rsi.toFixed(2)) : null,
      rsi1d:       tf1d && tf1d.rsi ? parseFloat(tf1d.rsi.toFixed(2)) : null,
      adx1d:       tf1d && tf1d.adx ? parseFloat(tf1d.adx.adx.toFixed(2)) : null,
      volume:      parseFloat(ref.volume.toFixed(2)),
      strategy:    'swing',
      horizon:     '1-7 jours',
      timestamp:   Date.now(),
    };
  } catch (err) {
    logger.error(`[Swing] getSwingSignal(${symbol}): ${err.message}`);
    return null;
  }
}

// ─── Ouvrir un swing — persisté dans Firestore ────────────────────────────
async function openSwing(exchange, userId, signal, amountUSDT) {
  try {
    const existing = await db.getActiveSwing(userId);
    if (existing) {
      return { ok: false, reason: 'Un swing est déjà actif pour cet utilisateur' };
    }

    const qty = amountUSDT / signal.price;

    let order;
    try {
      order = await exchange.createMarketOrder(
        signal.symbol,
        signal.side.toLowerCase(),
        qty
      );
    } catch (exchErr) {
      logger.error(`[Swing] Ordre Binance échoué: ${exchErr.message}`);
      return { ok: false, reason: `Binance: ${exchErr.message}` };
    }

    const swingData = {
      userId,
      symbol:     signal.symbol,
      side:       signal.side,
      entry:      signal.price,
      qty,
      amountUSDT,
      tp:         signal.tp,
      sl:         signal.sl,
      orderId:    order.id || `SWING_${userId}_${Date.now()}`,
      confidence: signal.confidence,
      trend4h:    signal.trend4h,
      trend1d:    signal.trend1d,
      openAt:     Date.now(),
      status:     'open',
      strategy:   'swing',
    };

    await db.saveActiveSwing(userId, swingData);

    logger.info(`[Swing] ✅ Ouvert user=${userId} ${signal.side} ${signal.symbol} @ ${signal.price} (${signal.confidence}%)`);
    return { ok: true, order, signal, swingData };
  } catch (err) {
    logger.error(`[Swing] openSwing error: ${err.message}`);
    return { ok: false, reason: err.message };
  }
}

// ─── Monitorer les swings actifs (appelé par le scheduler) ────────────────
async function monitorSwings(exchange, notifierFn) {
  try {
    const actifs = await db.getAllActiveSwings();
    if (!actifs || actifs.length === 0) return;

    for (const swing of actifs) {
      try {
        const ticker = await exchange.fetchTicker(swing.symbol);
        const price  = ticker.last;
        const age    = Date.now() - swing.openAt;

        let closeReason = null;

        if (swing.side === 'BUY') {
          if (price >= swing.tp) closeReason = '✅ TP atteint';
          if (price <= swing.sl) closeReason = '🛑 SL déclenché';
        } else {
          if (price <= swing.tp) closeReason = '✅ TP atteint';
          if (price >= swing.sl) closeReason = '🛑 SL déclenché';
        }

        if (age >= SWING_CONFIG.maxDuration) closeReason = '⏱ Timeout (7 jours)';

        if (closeReason) {
          const pnlPct  = swing.side === 'BUY'
            ? ((price - swing.entry) / swing.entry * 100)
            : ((swing.entry - price) / swing.entry * 100);
          const pnlUSDT = (pnlPct / 100) * swing.amountUSDT;

          await db.closeActiveSwing(swing.userId, {
            exitPrice: price,
            pnlPct:    parseFloat(pnlPct.toFixed(2)),
            pnlUSDT:   parseFloat(pnlUSDT.toFixed(4)),
            closeAt:   Date.now(),
            reason:    closeReason,
          });

          logger.info(`[Swing] Fermé user=${swing.userId} ${closeReason} PnL=${pnlPct.toFixed(2)}% (${pnlUSDT.toFixed(2)} USDT)`);

          if (typeof notifierFn === 'function') {
            await notifierFn(swing.userId, {
              type:    'swing_closed',
              symbol:  swing.symbol,
              side:    swing.side,
              entry:   swing.entry,
              exit:    price,
              pnlPct:  parseFloat(pnlPct.toFixed(2)),
              pnlUSDT: parseFloat(pnlUSDT.toFixed(4)),
              reason:  closeReason,
            });
          }
        }
      } catch (err) {
        logger.error(`[Swing] monitorSwings user=${swing.userId}: ${err.message}`);
      }
    }
  } catch (err) {
    logger.error(`[Swing] monitorSwings global: ${err.message}`);
  }
}

// ─── Scanner toutes les paires ────────────────────────────────────────────
async function scanPairs(exchange) {
  const signals = [];
  for (const symbol of SWING_CONFIG.pairs) {
    const sig = await getSwingSignal(exchange, symbol);
    if (sig) signals.push(sig);
  }
  return signals.sort((a, b) => b.confidence - a.confidence);
}

// ─── Helpers publics ───────────────────────────────────────────────────────
async function getActiveSwing(userId) {
  return await db.getActiveSwing(userId);
}

async function closeSwingManually(userId) {
  const swing = await db.getActiveSwing(userId);
  if (!swing) return false;
  await db.closeActiveSwing(userId, {
    exitPrice: swing.entry,
    pnlPct:    0,
    pnlUSDT:   0,
    closeAt:   Date.now(),
    reason:    'Fermé manuellement',
  });
  return true;
}

module.exports = {
  getSwingSignal,
  openSwing,
  monitorSwings,
  scanPairs,
  getActiveSwing,
  closeSwingManually,
  SWING_CONFIG,
};