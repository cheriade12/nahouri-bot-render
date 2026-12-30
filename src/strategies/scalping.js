// ============================================================
// src/strategies/scalping.js — Nahouri Bot v5.0
// Scalping IA — RSI + EMA + DeepSeek — CommonJS UNIQUEMENT
// ============================================================

'use strict';

const axios  = require('axios');
const logger = require('../utils/logger');
const db     = require('../storage/database');
const config = require('../config');

// ─── Configuration ─────────────────────────────────────────────────────────
const SCALPING_CONFIG = {
  timeframe:       '1m',
  profitTarget:    0.008,   // 0.8% TP
  stopLoss:        0.004,   // 0.4% SL
  maxDuration:     300,     // 5 min max par trade (secondes)
  minVolume:       50000,   // Volume moyen min USDT sur 5 bougies
  rsiOverbought:   72,
  rsiOversold:     28,
  emaFast:         8,
  emaSlow:         21,
  minConfidence:   55,      // Score IA minimum pour ouvrir un trade
  pairs: ['BTC/USDT', 'ETH/USDT', 'BNB/USDT', 'SOL/USDT', 'XRP/USDT'],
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

function calcMACD(closes, fast = 12, slow = 26, signal = 9) {
  if (!closes || closes.length < slow + signal) return null;
  const emaFast   = calcEMA(closes, fast);
  const emaSlow   = calcEMA(closes, slow);
  if (!emaFast || !emaSlow) return null;
  const macdLine  = emaFast - emaSlow;
  // Signal simplifié : EMA du MACD sur dernières valeurs
  const macdVals  = closes.slice(-signal).map((_, i) => {
    const slice = closes.slice(0, closes.length - signal + i + 1);
    const ef = calcEMA(slice, fast);
    const es = calcEMA(slice, slow);
    return ef && es ? ef - es : 0;
  });
  const signalLine = calcEMA(macdVals, signal);
  return { macdLine, signalLine, histogram: macdLine - (signalLine || 0) };
}

function calcAvgVolume(candles, periods = 5) {
  if (!candles || candles.length < periods) return 0;
  return candles.slice(-periods).reduce((sum, c) => sum + (c[5] || 0), 0) / periods;
}

// ─── Analyse DeepSeek (appel API réel) ────────────────────────────────────
async function deepSeekAnalysis(symbol, indicators) {
  const { rsi, emaFast, emaSlow, macd, price, volume } = indicators;

  // Score local (fallback si DeepSeek indisponible)
  let bullScore = 0;
  let bearScore = 0;

  if (rsi < SCALPING_CONFIG.rsiOversold)   bullScore += 30;
  if (rsi > SCALPING_CONFIG.rsiOverbought) bearScore += 30;
  if (emaFast > emaSlow)  bullScore += 25; else bearScore += 25;
  if (price > emaFast * 1.001) bullScore += 15;
  if (price < emaFast * 0.999) bearScore += 15;
  if (macd && macd.histogram > 0) bullScore += 15;
  if (macd && macd.histogram < 0) bearScore += 15;
  if (volume > SCALPING_CONFIG.minVolume) { bullScore += 10; bearScore += 10; }

  // Appel DeepSeek si clé disponible
  const deepseekKey = config.env.DEEPSEEK_API_KEY;
  if (deepseekKey) {
    try {
      const prompt = [
        `Analyse rapide de scalping pour ${symbol} sur timeframe 1m.`,
        `Données techniques actuelles :`,
        `- Prix : ${price}`,
        `- RSI(14) : ${rsi.toFixed(2)}`,
        `- EMA(8) : ${emaFast.toFixed(4)} | EMA(21) : ${emaSlow.toFixed(4)}`,
        `- MACD histogram : ${macd ? macd.histogram.toFixed(6) : 'N/A'}`,
        `- Volume moyen 5 bougies USDT : ${volume.toFixed(0)}`,
        ``,
        `Réponds UNIQUEMENT en JSON strict sans markdown :`,
        `{"signal":"BUY|SELL|NEUTRAL","confidence":0-100,"reason":"courte raison en français"}`,
      ].join('\n');

      const response = await axios.post(
        'https://api.deepseek.com/v1/chat/completions',
        {
          model:      'deepseek-chat',
          max_tokens: 100,
          messages:   [{ role: 'user', content: prompt }],
        },
        {
          headers: {
            'Authorization': `Bearer ${deepseekKey}`,
            'Content-Type':  'application/json',
          },
          timeout: 5000,
        }
      );

      const raw  = response.data.choices[0].message.content.trim();
      const json = JSON.parse(raw.replace(/```json|```/g, '').trim());

      if (['BUY', 'SELL', 'NEUTRAL'].includes(json.signal)) {
        // Fusion score local + IA (pondération 40% local / 60% IA)
        const aiBoost = json.signal === 'BUY'  ? json.confidence * 0.6
                      : json.signal === 'SELL' ? -json.confidence * 0.6
                      : 0;
        bullScore += aiBoost > 0 ?  aiBoost : 0;
        bearScore += aiBoost < 0 ? -aiBoost : 0;

        logger.info(`[Scalping] DeepSeek ${symbol}: ${json.signal} (${json.confidence}%) — ${json.reason}`);
      }
    } catch (err) {
      logger.warn(`[Scalping] DeepSeek indisponible (${err.message}) — score local utilisé`);
    }
  }

  const totalScore = bullScore + bearScore;
  const confidence = totalScore > 0 ? Math.round(Math.max(bullScore, bearScore) / totalScore * 100) : 0;
  const signal     = bullScore > bearScore + 15 ? 'BUY'
                   : bearScore > bullScore + 15 ? 'SELL'
                   : 'NEUTRAL';

  return { signal, confidence, bullScore, bearScore };
}

// ─── Signal scalping principal ─────────────────────────────────────────────
async function getScalpSignal(exchange, symbol) {
  try {
    const ohlcv = await exchange.fetchOHLCV(symbol, SCALPING_CONFIG.timeframe, undefined, 60);
    if (!ohlcv || ohlcv.length < 35) return null;

    const closes  = ohlcv.map(c => c[4]);
    const price   = closes[closes.length - 1];
    const rsi     = calcRSI(closes);
    const emaFast = calcEMA(closes, SCALPING_CONFIG.emaFast);
    const emaSlow = calcEMA(closes, SCALPING_CONFIG.emaSlow);
    const macd    = calcMACD(closes);
    const volume  = calcAvgVolume(ohlcv);

    if (!rsi || !emaFast || !emaSlow) return null;

    // Filtre volume minimum
    if (volume < SCALPING_CONFIG.minVolume) {
      logger.debug(`[Scalping] ${symbol} — volume insuffisant (${volume.toFixed(0)} < ${SCALPING_CONFIG.minVolume})`);
      return null;
    }

    const ai = await deepSeekAnalysis(symbol, { rsi, emaFast, emaSlow, macd, price, volume });

    if (ai.signal === 'NEUTRAL' || ai.confidence < SCALPING_CONFIG.minConfidence) return null;

    const tp = ai.signal === 'BUY'
      ? price * (1 + SCALPING_CONFIG.profitTarget)
      : price * (1 - SCALPING_CONFIG.profitTarget);

    const sl = ai.signal === 'BUY'
      ? price * (1 - SCALPING_CONFIG.stopLoss)
      : price * (1 + SCALPING_CONFIG.stopLoss);

    return {
      symbol,
      side:       ai.signal,
      price,
      tp,
      sl,
      rsi:        parseFloat(rsi.toFixed(2)),
      emaFast:    parseFloat(emaFast.toFixed(6)),
      emaSlow:    parseFloat(emaSlow.toFixed(6)),
      macd:       macd ? parseFloat(macd.histogram.toFixed(8)) : null,
      volume:     parseFloat(volume.toFixed(2)),
      confidence: ai.confidence,
      timeframe:  SCALPING_CONFIG.timeframe,
      timestamp:  Date.now(),
    };
  } catch (err) {
    logger.error(`[Scalping] getScalpSignal(${symbol}): ${err.message}`);
    return null;
  }
}

// ─── Ouvrir un scalp — persisté dans Firestore ────────────────────────────
async function openScalp(exchange, userId, signal, amountUSDT) {
  try {
    // Vérifier si scalp déjà actif en Firestore
    const existing = await db.getActiveScalp(userId);
    if (existing) {
      return { ok: false, reason: 'Un scalp est déjà actif pour cet utilisateur' };
    }

    const qty = amountUSDT / signal.price;

    // Ordre market réel sur Binance
    let order;
    try {
      order = await exchange.createMarketOrder(
        signal.symbol,
        signal.side.toLowerCase(),
        qty
      );
    } catch (exchErr) {
      logger.error(`[Scalping] Ordre Binance échoué: ${exchErr.message}`);
      return { ok: false, reason: `Binance: ${exchErr.message}` };
    }

    const scalpData = {
      userId,
      symbol:      signal.symbol,
      side:        signal.side,
      entry:       signal.price,
      qty,
      amountUSDT,
      tp:          signal.tp,
      sl:          signal.sl,
      orderId:     order.id || `SCALP_${userId}_${Date.now()}`,
      confidence:  signal.confidence,
      openAt:      Date.now(),
      status:      'open',
      strategy:    'scalping',
    };

    // Persister dans Firestore
    await db.saveActiveScalp(userId, scalpData);

    logger.info(`[Scalping] ✅ Ouvert user=${userId} ${signal.side} ${signal.symbol} @ ${signal.price} (${signal.confidence}%)`);
    return { ok: true, order, signal, scalpData };
  } catch (err) {
    logger.error(`[Scalping] openScalp error: ${err.message}`);
    return { ok: false, reason: err.message };
  }
}

// ─── Monitorer les scalps actifs (appelé par le scheduler) ────────────────
async function monitorScalps(exchange, notifierFn) {
  try {
    const actifs = await db.getAllActiveScalps();
    if (!actifs || actifs.length === 0) return;

    for (const scalp of actifs) {
      try {
        const ticker = await exchange.fetchTicker(scalp.symbol);
        const price  = ticker.last;
        const age    = (Date.now() - scalp.openAt) / 1000;

        let closeReason = null;

        if (scalp.side === 'BUY') {
          if (price >= scalp.tp) closeReason = '✅ TP atteint';
          if (price <= scalp.sl) closeReason = '🛑 SL déclenché';
        } else {
          if (price <= scalp.tp) closeReason = '✅ TP atteint';
          if (price >= scalp.sl) closeReason = '🛑 SL déclenché';
        }

        if (age >= SCALPING_CONFIG.maxDuration) closeReason = '⏱ Timeout (5min)';

        if (closeReason) {
          const pnlPct  = scalp.side === 'BUY'
            ? ((price - scalp.entry) / scalp.entry * 100)
            : ((scalp.entry - price) / scalp.entry * 100);

          const pnlUSDT = (pnlPct / 100) * scalp.amountUSDT;

          // Fermeture Firestore
          await db.closeActiveScalp(scalp.userId, {
            exitPrice: price,
            pnlPct:    parseFloat(pnlPct.toFixed(2)),
            pnlUSDT:   parseFloat(pnlUSDT.toFixed(4)),
            closeAt:   Date.now(),
            reason:    closeReason,
          });

          logger.info(`[Scalping] Fermé user=${scalp.userId} ${closeReason} PnL=${pnlPct.toFixed(2)}% (${pnlUSDT.toFixed(2)} USDT)`);

          if (typeof notifierFn === 'function') {
            await notifierFn(scalp.userId, {
              type:     'scalp_closed',
              symbol:   scalp.symbol,
              side:     scalp.side,
              entry:    scalp.entry,
              exit:     price,
              pnlPct:   parseFloat(pnlPct.toFixed(2)),
              pnlUSDT:  parseFloat(pnlUSDT.toFixed(4)),
              reason:   closeReason,
            });
          }
        }
      } catch (err) {
        logger.error(`[Scalping] monitorScalps user=${scalp.userId}: ${err.message}`);
      }
    }
  } catch (err) {
    logger.error(`[Scalping] monitorScalps global: ${err.message}`);
  }
}

// ─── Scanner toutes les paires (trié par confiance) ───────────────────────
async function scanPairs(exchange) {
  const signals = [];
  for (const symbol of SCALPING_CONFIG.pairs) {
    const sig = await getScalpSignal(exchange, symbol);
    if (sig) signals.push(sig);
  }
  return signals.sort((a, b) => b.confidence - a.confidence);
}

// ─── Helpers publics ───────────────────────────────────────────────────────
async function getActiveScalp(userId) {
  return await db.getActiveScalp(userId);
}

async function closeScalpManually(userId) {
  const scalp = await db.getActiveScalp(userId);
  if (!scalp) return false;
  await db.closeActiveScalp(userId, {
    exitPrice: scalp.entry,
    pnlPct:    0,
    pnlUSDT:   0,
    closeAt:   Date.now(),
    reason:    'Fermé manuellement',
  });
  return true;
}

module.exports = {
  getScalpSignal,
  openScalp,
  monitorScalps,
  scanPairs,
  getActiveScalp,
  closeScalpManually,
  SCALPING_CONFIG,
};