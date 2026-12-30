/**
 * NAHOURI BOT v5.0 — src/analysis/indicators.js
 * Calcul des indicateurs techniques : RSI, MACD, Bollinger Bands, EMA, ATR
 * Calculs purs — aucune dépendance externe, CommonJS.
 */

'use strict';

// ─── Helpers de base ──────────────────────────────────────────────────────────

/**
 * Extrait les prix de clôture depuis un tableau OHLCV.
 * @param {number[][]} ohlcv  [[timestamp, open, high, low, close, volume], ...]
 * @returns {number[]}
 */
function closes(ohlcv) {
  return ohlcv.map((c) => parseFloat(c[4]));
}

/**
 * Extrait les hauts.
 * @param {number[][]} ohlcv
 * @returns {number[]}
 */
function highs(ohlcv) {
  return ohlcv.map((c) => parseFloat(c[2]));
}

/**
 * Extrait les bas.
 * @param {number[][]} ohlcv
 * @returns {number[]}
 */
function lows(ohlcv) {
  return ohlcv.map((c) => parseFloat(c[3]));
}

// ─── EMA ─────────────────────────────────────────────────────────────────────

/**
 * Calcule une EMA (Exponential Moving Average) sur un tableau de prix.
 *
 * @param {number[]} prices
 * @param {number}   period
 * @returns {number[]}  Tableau de la même longueur (NaN pour les premières valeurs)
 */
function calcEMA(prices, period) {
  if (!prices || prices.length < period) return [];

  const k      = 2 / (period + 1);
  const result = new Array(prices.length).fill(NaN);

  // Première EMA = SMA des `period` premières valeurs
  let sum = 0;
  for (let i = 0; i < period; i++) sum += prices[i];
  result[period - 1] = sum / period;

  for (let i = period; i < prices.length; i++) {
    result[i] = prices[i] * k + result[i - 1] * (1 - k);
  }

  return result;
}

/**
 * Retourne la dernière valeur EMA pour un tableau de prix.
 *
 * @param {number[]} prices
 * @param {number}   period
 * @returns {number|null}
 */
function ema(prices, period) {
  const arr = calcEMA(prices, period);
  const val = arr[arr.length - 1];
  return isNaN(val) ? null : parseFloat(val.toFixed(8));
}

// ─── SMA ─────────────────────────────────────────────────────────────────────

/**
 * Calcule une SMA (Simple Moving Average).
 *
 * @param {number[]} prices
 * @param {number}   period
 * @returns {number|null}
 */
function sma(prices, period) {
  if (!prices || prices.length < period) return null;
  const slice = prices.slice(-period);
  return parseFloat((slice.reduce((a, b) => a + b, 0) / period).toFixed(8));
}

// ─── RSI ─────────────────────────────────────────────────────────────────────

/**
 * Calcule le RSI (Relative Strength Index).
 *
 * @param {number[]} prices   Tableau de prix de clôture
 * @param {number}   period   Défaut 14
 * @returns {{ value: number|null, signal: 'overbought'|'oversold'|'neutral' }}
 */
function rsi(prices, period = 14) {
  if (!prices || prices.length < period + 1) {
    return { value: null, signal: 'neutral' };
  }

  // Calcul des variations
  const changes = [];
  for (let i = 1; i < prices.length; i++) {
    changes.push(prices[i] - prices[i - 1]);
  }

  // Premières moyennes gain/perte (SMA sur `period`)
  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 0; i < period; i++) {
    if (changes[i] > 0) avgGain += changes[i];
    else                avgLoss += Math.abs(changes[i]);
  }
  avgGain /= period;
  avgLoss /= period;

  // Lissage de Wilder pour le reste
  for (let i = period; i < changes.length; i++) {
    const gain = changes[i] > 0 ? changes[i] : 0;
    const loss = changes[i] < 0 ? Math.abs(changes[i]) : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
  }

  if (avgLoss === 0) return { value: 100, signal: 'overbought' };

  const rs    = avgGain / avgLoss;
  const value = parseFloat((100 - 100 / (1 + rs)).toFixed(2));

  let signal = 'neutral';
  if (value >= 70) signal = 'overbought';
  if (value <= 30) signal = 'oversold';

  return { value, signal };
}

// ─── MACD ─────────────────────────────────────────────────────────────────────

/**
 * Calcule le MACD (Moving Average Convergence Divergence).
 *
 * @param {number[]} prices
 * @param {number}   fastPeriod   Défaut 12
 * @param {number}   slowPeriod   Défaut 26
 * @param {number}   signalPeriod Défaut 9
 * @returns {{
 *   macd: number|null,
 *   signal: number|null,
 *   histogram: number|null,
 *   cross: 'bullish'|'bearish'|'none'
 * }}
 */
function macd(prices, fastPeriod = 12, slowPeriod = 26, signalPeriod = 9) {
  const empty = { macd: null, signal: null, histogram: null, cross: 'none' };
  if (!prices || prices.length < slowPeriod + signalPeriod) return empty;

  const fastEMA = calcEMA(prices, fastPeriod);
  const slowEMA = calcEMA(prices, slowPeriod);

  // Ligne MACD = EMA rapide - EMA lente
  const macdLine = fastEMA.map((v, i) =>
    isNaN(v) || isNaN(slowEMA[i]) ? NaN : v - slowEMA[i]
  );

  // Filtrer les NaN pour la ligne signal
  const validMacd = macdLine.filter((v) => !isNaN(v));
  if (validMacd.length < signalPeriod) return empty;

  const signalArr = calcEMA(validMacd, signalPeriod);
  const sigVal    = signalArr[signalArr.length - 1];
  const macdVal   = validMacd[validMacd.length - 1];

  if (isNaN(sigVal) || isNaN(macdVal)) return empty;

  const histogram  = parseFloat((macdVal - sigVal).toFixed(8));
  const macdResult = parseFloat(macdVal.toFixed(8));
  const sigResult  = parseFloat(sigVal.toFixed(8));

  // Détection croisement (dernière vs avant-dernière valeur)
  let cross = 'none';
  if (validMacd.length >= 2 && signalArr.length >= 2) {
    const prevMacd   = validMacd[validMacd.length - 2];
    const prevSignal = signalArr[signalArr.length - 2];
    if (!isNaN(prevMacd) && !isNaN(prevSignal)) {
      if (prevMacd < prevSignal && macdVal > sigVal) cross = 'bullish';
      if (prevMacd > prevSignal && macdVal < sigVal) cross = 'bearish';
    }
  }

  return { macd: macdResult, signal: sigResult, histogram, cross };
}

// ─── Bollinger Bands ─────────────────────────────────────────────────────────

/**
 * Calcule les Bandes de Bollinger.
 *
 * @param {number[]} prices
 * @param {number}   period  Défaut 20
 * @param {number}   stdDev  Défaut 2
 * @returns {{
 *   upper: number|null,
 *   middle: number|null,
 *   lower: number|null,
 *   bandwidth: number|null,
 *   signal: 'overbought'|'oversold'|'neutral'
 * }}
 */
function bollingerBands(prices, period = 20, stdDev = 2) {
  const empty = { upper: null, middle: null, lower: null, bandwidth: null, signal: 'neutral' };
  if (!prices || prices.length < period) return empty;

  const slice  = prices.slice(-period);
  const middle = slice.reduce((a, b) => a + b, 0) / period;

  // Écart-type
  const variance = slice.reduce((acc, p) => acc + Math.pow(p - middle, 2), 0) / period;
  const std      = Math.sqrt(variance);

  const upper     = parseFloat((middle + stdDev * std).toFixed(8));
  const lower     = parseFloat((middle - stdDev * std).toFixed(8));
  const middleF   = parseFloat(middle.toFixed(8));
  const bandwidth = parseFloat(((upper - lower) / middleF).toFixed(6));

  const lastPrice = prices[prices.length - 1];
  let signal = 'neutral';
  if (lastPrice >= upper) signal = 'overbought';
  if (lastPrice <= lower) signal = 'oversold';

  return { upper, middle: middleF, lower, bandwidth, signal };
}

// ─── ATR ─────────────────────────────────────────────────────────────────────

/**
 * Calcule l'ATR (Average True Range) — mesure la volatilité.
 *
 * @param {number[][]} ohlcv   [[ts, open, high, low, close, vol], ...]
 * @param {number}     period  Défaut 14
 * @returns {number|null}
 */
function atr(ohlcv, period = 14) {
  if (!ohlcv || ohlcv.length < period + 1) return null;

  const h = highs(ohlcv);
  const l = lows(ohlcv);
  const c = closes(ohlcv);

  // True Range = max(high-low, |high-prevClose|, |low-prevClose|)
  const trueRanges = [];
  for (let i = 1; i < ohlcv.length; i++) {
    const hl  = h[i] - l[i];
    const hpc = Math.abs(h[i] - c[i - 1]);
    const lpc = Math.abs(l[i] - c[i - 1]);
    trueRanges.push(Math.max(hl, hpc, lpc));
  }

  if (trueRanges.length < period) return null;

  // Première ATR = SMA
  let atrVal = trueRanges.slice(0, period).reduce((a, b) => a + b, 0) / period;

  // Lissage de Wilder
  for (let i = period; i < trueRanges.length; i++) {
    atrVal = (atrVal * (period - 1) + trueRanges[i]) / period;
  }

  return parseFloat(atrVal.toFixed(8));
}

// ─── Analyse complète ─────────────────────────────────────────────────────────

/**
 * Lance tous les indicateurs sur un jeu OHLCV et retourne un résumé.
 * Utilisé par le moteur de signaux.
 *
 * @param {number[][]} ohlcv     Données OHLCV Binance
 * @param {object}     [opts]    Options de personnalisation des périodes
 * @returns {object}   Résumé complet des indicateurs + signal global
 */
function analyze(ohlcv, opts = {}) {
  const {
    rsiPeriod      = 14,
    emaPeriods     = [9, 21, 50, 200],
    macdFast       = 12,
    macdSlow       = 26,
    macdSignal     = 9,
    bbPeriod       = 20,
    bbStdDev       = 2,
    atrPeriod      = 14,
  } = opts;

  if (!ohlcv || ohlcv.length < 50) {
    return { error: 'Données OHLCV insuffisantes (min 50 bougies)' };
  }

  const priceArr = closes(ohlcv);
  const lastPrice = priceArr[priceArr.length - 1];

  // ── Calcul des indicateurs ──
  const rsiResult  = rsi(priceArr, rsiPeriod);
  const macdResult = macd(priceArr, macdFast, macdSlow, macdSignal);
  const bbResult   = bollingerBands(priceArr, bbPeriod, bbStdDev);
  const atrResult  = atr(ohlcv, atrPeriod);

  // EMAs multiples
  const emaResults = {};
  for (const p of emaPeriods) {
    emaResults[`ema${p}`] = ema(priceArr, p);
  }

  // ── Signal global (vote majoritaire) ──
  let bullishCount = 0;
  let bearishCount = 0;

  // RSI
  if (rsiResult.signal === 'oversold')   bullishCount++;
  if (rsiResult.signal === 'overbought') bearishCount++;

  // MACD croisement
  if (macdResult.cross === 'bullish') bullishCount++;
  if (macdResult.cross === 'bearish') bearishCount++;

  // MACD histogram positif/négatif
  if (macdResult.histogram !== null) {
    if (macdResult.histogram > 0) bullishCount++;
    else                          bearishCount++;
  }

  // Bollinger Bands
  if (bbResult.signal === 'oversold')   bullishCount++;
  if (bbResult.signal === 'overbought') bearishCount++;

  // EMA trend (prix vs EMA21)
  if (emaResults.ema21 !== null) {
    if (lastPrice > emaResults.ema21) bullishCount++;
    else                              bearishCount++;
  }

  // EMA croisement 9/21
  if (emaResults.ema9 !== null && emaResults.ema21 !== null) {
    if (emaResults.ema9 > emaResults.ema21) bullishCount++;
    else                                    bearishCount++;
  }

  let globalSignal = 'NEUTRAL';
  const total = bullishCount + bearishCount;
  if (total > 0) {
    const bullPct = bullishCount / total;
    if (bullPct >= 0.65) globalSignal = 'BUY';
    if (bullPct <= 0.35) globalSignal = 'SELL';
  }

  return {
    lastPrice,
    signal: globalSignal,
    confidence: total > 0 ? Math.round((Math.max(bullishCount, bearishCount) / total) * 100) : 0,
    bullishCount,
    bearishCount,
    indicators: {
      rsi:     rsiResult,
      macd:    macdResult,
      bb:      bbResult,
      atr:     atrResult,
      ...emaResults,
    },
  };
}

// ─── Exports ──────────────────────────────────────────────────────────────────

module.exports = {
  // Indicateurs individuels
  ema,
  sma,
  rsi,
  macd,
  bollingerBands,
  atr,
  // Analyse complète
  analyze,
  // Helpers OHLCV
  closes,
  highs,
  lows,
  // Calcul interne exposé pour les tests
  calcEMA,
};