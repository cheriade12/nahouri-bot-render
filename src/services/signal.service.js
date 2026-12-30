'use strict';

// src/services/signal.service.js
// Nahouri Bot v5.1 — Génération signaux RSI + MACD + Bollinger + Fear&Greed

const { getOHLCV, getCurrentPrice, getFearGreedIndex } = require('./market.service');
const { INDICATORS } = require('../config/constants');
const logger = require('../utils/logger');

// ─── RSI ──────────────────────────────────────────────────────────────────────
function calcRSI(closes, period = INDICATORS.RSI_PERIOD) {
  if (closes.length < period + 1) return null;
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
  return Math.round(100 - (100 / (1 + rs)));
}

// ─── EMA ──────────────────────────────────────────────────────────────────────
function calcEMA(closes, period) {
  if (closes.length < period) return null;
  const k = 2 / (period + 1);
  let ema = closes.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (let i = period; i < closes.length; i++) {
    ema = closes[i] * k + ema * (1 - k);
  }
  return ema;
}

// ─── MACD ─────────────────────────────────────────────────────────────────────
function calcMACD(closes) {
  const { MACD_FAST, MACD_SLOW, MACD_SIGNAL } = INDICATORS;
  if (closes.length < MACD_SLOW + MACD_SIGNAL) return null;

  const ema12 = calcEMA(closes, MACD_FAST);
  const ema26 = calcEMA(closes, MACD_SLOW);
  if (ema12 === null || ema26 === null) return null;

  const macdLine = ema12 - ema26;

  // Calcul ligne signal sur les 9 dernières valeurs MACD
  const macdValues = [];
  for (let i = MACD_SLOW - 1; i < closes.length; i++) {
    const e12 = calcEMA(closes.slice(0, i + 1), MACD_FAST);
    const e26 = calcEMA(closes.slice(0, i + 1), MACD_SLOW);
    if (e12 !== null && e26 !== null) macdValues.push(e12 - e26);
  }

  const signalLine = calcEMA(macdValues, MACD_SIGNAL);
  if (signalLine === null) return null;

  return {
    macd:      parseFloat(macdLine.toFixed(6)),
    signal:    parseFloat(signalLine.toFixed(6)),
    histogram: parseFloat((macdLine - signalLine).toFixed(6)),
  };
}

// ─── Bollinger Bands ──────────────────────────────────────────────────────────
function calcBollinger(closes, period = INDICATORS.BB_PERIOD, std = INDICATORS.BB_STD) {
  if (closes.length < period) return null;
  const slice = closes.slice(-period);
  const mean  = slice.reduce((a, b) => a + b, 0) / period;
  const variance = slice.reduce((s, v) => s + Math.pow(v - mean, 2), 0) / period;
  const stdDev = Math.sqrt(variance);
  return {
    upper:  parseFloat((mean + std * stdDev).toFixed(4)),
    middle: parseFloat(mean.toFixed(4)),
    lower:  parseFloat((mean - std * stdDev).toFixed(4)),
  };
}

// ─── Interprétation du signal ─────────────────────────────────────────────────
function interpretSignal(rsi, macd, price, bb, fng) {
  let score = 0;
  const reasons = [];

  // RSI
  if (rsi !== null) {
    if (rsi < INDICATORS.RSI_OVERSOLD) {
      score += 2; reasons.push(`RSI survendu (${rsi})`);
    } else if (rsi < 45) {
      score += 1; reasons.push(`RSI bas (${rsi})`);
    } else if (rsi > INDICATORS.RSI_OVERBOUGHT) {
      score -= 2; reasons.push(`RSI suracheté (${rsi})`);
    } else if (rsi > 55) {
      score -= 1; reasons.push(`RSI élevé (${rsi})`);
    }
  }

  // MACD
  if (macd !== null) {
    if (macd.histogram > 0) {
      score += 1; reasons.push('MACD haussier');
    } else {
      score -= 1; reasons.push('MACD baissier');
    }
    if (macd.macd > macd.signal) {
      score += 1; reasons.push('MACD au-dessus du signal');
    } else {
      score -= 1; reasons.push('MACD sous le signal');
    }
  }

  // Bollinger
  if (bb !== null && price) {
    if (price <= bb.lower) {
      score += 1; reasons.push('Prix sous bande basse (survente)');
    } else if (price >= bb.upper) {
      score -= 1; reasons.push('Prix sur bande haute (surachat)');
    }
  }

  // Fear & Greed
  if (fng) {
    if (fng.value < 25) {
      score += 1; reasons.push(`Peur extrême — opportunité (${fng.value})`);
    } else if (fng.value > 75) {
      score -= 1; reasons.push(`Cupidité extrême — prudence (${fng.value})`);
    }
  }

  // Résultat
  let direction, emoji, force;
  if      (score >= 4)  { direction = 'ACHAT FORT';  emoji = '🟢'; force = 'Fort'; }
  else if (score >= 2)  { direction = 'ACHAT';        emoji = '🟡'; force = 'Modéré'; }
  else if (score <= -4) { direction = 'VENTE FORTE';  emoji = '🔴'; force = 'Fort'; }
  else if (score <= -2) { direction = 'VENTE';        emoji = '🟠'; force = 'Modéré'; }
  else                  { direction = 'NEUTRE';        emoji = '⚪'; force = 'Faible'; }

  return { direction, emoji, force, score, reasons };
}

// ─── Génération signal complet pour une paire ─────────────────────────────────
async function generateSignal(symbol) {
  try {
    const [candles, priceData, fng] = await Promise.all([
      getOHLCV(symbol, '1h', 50),
      getCurrentPrice(symbol),
      getFearGreedIndex(),
    ]);

    if (!candles || candles.length < 20) {
      logger.warn(`[signal.service] Pas assez de bougies pour ${symbol} (${candles ? candles.length : 0})`);
      return null;
    }

    const closes = candles.map(c => c.close);
    const price  = priceData ? priceData.price : closes[closes.length - 1];

    const rsi    = calcRSI(closes);
    const macd   = calcMACD(closes);
    const bb     = calcBollinger(closes);
    const interp = interpretSignal(rsi, macd, price, bb, fng);

    return {
      symbol,
      price,
      change24h:  priceData ? priceData.change24h : null,
      rsi,
      macd,
      bollinger:  bb,
      fearGreed:  fng,
      signal:     interp.direction,
      emoji:      interp.emoji,
      force:      interp.force,
      score:      interp.score,
      reasons:    interp.reasons,
      timestamp:  new Date().toISOString(),
    };
  } catch (err) {
    logger.error(`[signal.service] generateSignal ${symbol}: ${err.message}`);
    return null;
  }
}

// ─── Génération signaux pour toutes les paires ────────────────────────────────
async function generateAllSignals(pairs) {
  const results = await Promise.allSettled(pairs.map(p => generateSignal(p)));
  return results
    .filter(r => r.status === 'fulfilled' && r.value !== null)
    .map(r => r.value);
}

module.exports = {
  generateSignal,
  generateAllSignals,
  calcRSI,
  calcMACD,
  calcBollinger,
};
