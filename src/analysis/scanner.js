/**
 * NAHOURI BOT v5.0 — src/analysis/scanner.js
 * Scanner de marché : 50+ paires Binance en temps réel
 * Détecte les opportunités de trading multi-stratégies
 * CommonJS UNIQUEMENT — require() / module.exports
 */

'use strict';

const ccxt = require('ccxt');
const { db, rtdb } = require('../storage/database');
const { calculateRSI, calculateMACD, calculateBollingerBands, calculateEMA } = require('./engines/indicators');
const { getMarketSentiment } = require('./sentiment');
const { analyzeWithAI } = require('./market-ai');
const logger = require('../utils/logger');
const admin = require('firebase-admin');

// ─── CONFIGURATION ────────────────────────────────────────────────────────────

const SCANNER_CONFIG = {
  // Intervalle de scan (ms)
  SCAN_INTERVAL_MS: 5 * 60 * 1000,        // 5 minutes
  ALERT_COOLDOWN_MS: 15 * 60 * 1000,      // 15 min entre 2 alertes même paire
  MAX_PAIRS_PER_SCAN: 60,                  // Limite API Binance
  MIN_VOLUME_USDT: 500_000,               // Volume 24h minimum (USDT)
  MIN_SIGNAL_SCORE: 65,                   // Score minimum pour alerte (0-100)

  // Seuils techniques
  RSI_OVERSOLD: 30,
  RSI_OVERBOUGHT: 70,
  RSI_NEUTRAL_LOW: 40,
  RSI_NEUTRAL_HIGH: 60,
  VOLUME_SPIKE_MULTIPLIER: 2.0,           // x2 volume moyen = spike
  PRICE_CHANGE_MIN_PCT: 2.0,             // % min de variation prix 24h

  // Timeframes à analyser
  TIMEFRAMES: ['5m', '15m', '1h', '4h'],
  PRIMARY_TIMEFRAME: '15m',

  // Top paires à toujours surveiller
  PRIORITY_PAIRS: [
    'BTC/USDT', 'ETH/USDT', 'BNB/USDT', 'SOL/USDT', 'XRP/USDT',
    'ADA/USDT', 'DOGE/USDT', 'AVAX/USDT', 'DOT/USDT', 'MATIC/USDT',
    'LINK/USDT', 'UNI/USDT', 'LTC/USDT', 'ATOM/USDT', 'NEAR/USDT'
  ]
};

// ─── TYPES DE SIGNAUX ─────────────────────────────────────────────────────────

const SIGNAL_TYPES = {
  RSI_OVERSOLD:       { label: '📉 RSI Survendu',        emoji: '🟢', action: 'BUY' },
  RSI_OVERBOUGHT:     { label: '📈 RSI Suracheté',       emoji: '🔴', action: 'SELL' },
  MACD_BULLISH:       { label: '✅ Croisement MACD Haussier', emoji: '🟢', action: 'BUY' },
  MACD_BEARISH:       { label: '❌ Croisement MACD Baissier', emoji: '🔴', action: 'SELL' },
  BB_BREAKOUT_UP:     { label: '⬆️ Breakout Bollinger Haut', emoji: '🟢', action: 'BUY' },
  BB_BREAKOUT_DOWN:   { label: '⬇️ Breakout Bollinger Bas',  emoji: '🔴', action: 'SELL' },
  VOLUME_SPIKE:       { label: '💥 Spike Volume',         emoji: '⚡', action: 'WATCH' },
  TREND_REVERSAL:     { label: '🔄 Retournement Tendance', emoji: '🟡', action: 'WATCH' },
  DCA_OPPORTUNITY:    { label: '💰 Opportunité DCA',      emoji: '🟢', action: 'DCA' },
  STRONG_MOMENTUM:    { label: '🚀 Momentum Fort',        emoji: '🟢', action: 'BUY' }
};

// ─── STATE INTERNE ────────────────────────────────────────────────────────────

let exchange = null;
let scannerRunning = false;
let scanInterval = null;
let lastAlerts = new Map();      // paire -> timestamp dernière alerte
let scanStats = {
  totalScans: 0,
  totalSignals: 0,
  lastScanAt: null,
  pairsScanned: 0
};

// ─── INITIALISATION EXCHANGE ──────────────────────────────────────────────────

/**
 * Initialise la connexion CCXT Binance (lecture seule, pas de clé requise)
 */
async function initExchange() {
  if (exchange) return exchange;

  try {
    exchange = new ccxt.binance({
      enableRateLimit: true,
      options: {
        defaultType: 'spot',
        fetchOHLCVWarning: false
      }
    });

    // Charger les marchés disponibles
    await exchange.loadMarkets();
    logger.info('[Scanner] Exchange Binance initialisé — ' + Object.keys(exchange.markets).length + ' marchés chargés');
    return exchange;

  } catch (err) {
    logger.error('[Scanner] Erreur init exchange:', err.message);
    throw err;
  }
}

// ─── SÉLECTION DES PAIRES ─────────────────────────────────────────────────────

/**
 * Récupère les meilleures paires USDT triées par volume 24h
 */
async function selectTopPairs() {
  try {
    await initExchange();

    // Récupérer les tickers 24h pour toutes les paires USDT
    const tickers = await exchange.fetchTickers();
    const usdtPairs = [];

    for (const [symbol, ticker] of Object.entries(tickers)) {
      if (!symbol.endsWith('/USDT')) continue;
      if (!ticker.quoteVolume || ticker.quoteVolume < SCANNER_CONFIG.MIN_VOLUME_USDT) continue;
      if (!ticker.last || ticker.last <= 0) continue;

      // Exclure les paires leveragées/dérivés
      if (symbol.includes('UP/') || symbol.includes('DOWN/') || symbol.includes('BULL/') || symbol.includes('BEAR/')) continue;

      usdtPairs.push({
        symbol,
        volume24h: ticker.quoteVolume,
        price: ticker.last,
        change24h: ticker.percentage || 0
      });
    }

    // Trier par volume décroissant
    usdtPairs.sort((a, b) => b.volume24h - a.volume24h);

    // Prendre les top N paires
    const topPairs = usdtPairs.slice(0, SCANNER_CONFIG.MAX_PAIRS_PER_SCAN).map(p => p.symbol);

    // S'assurer que les paires prioritaires sont incluses
    for (const priority of SCANNER_CONFIG.PRIORITY_PAIRS) {
      if (!topPairs.includes(priority) && exchange.markets[priority]) {
        topPairs.push(priority);
      }
    }

    logger.info(`[Scanner] ${topPairs.length} paires sélectionnées pour ce scan`);
    return topPairs;

  } catch (err) {
    logger.error('[Scanner] Erreur sélection paires:', err.message);
    // Fallback sur les paires prioritaires uniquement
    return SCANNER_CONFIG.PRIORITY_PAIRS;
  }
}

// ─── ANALYSE TECHNIQUE D'UNE PAIRE ───────────────────────────────────────────

/**
 * Analyse complète d'une paire sur le timeframe primaire
 * @param {string} symbol - Ex: "BTC/USDT"
 * @returns {Object} Résultat d'analyse
 */
async function analyzePair(symbol) {
  try {
    await initExchange();

    // Récupérer les OHLCV sur le timeframe primaire (100 bougies)
    const ohlcv = await exchange.fetchOHLCV(symbol, SCANNER_CONFIG.PRIMARY_TIMEFRAME, undefined, 100);
    if (!ohlcv || ohlcv.length < 30) return null;

    // Extraire les séries de prix
    const closes  = ohlcv.map(c => c[4]);
    const highs   = ohlcv.map(c => c[2]);
    const lows    = ohlcv.map(c => c[3]);
    const volumes = ohlcv.map(c => c[5]);
    const currentPrice = closes[closes.length - 1];

    // ── Indicateurs techniques ────────────────────────────────────────────────

    // RSI (14)
    const rsiValues = calculateRSI(closes, 14);
    const rsi = rsiValues[rsiValues.length - 1];
    const rsiPrev = rsiValues[rsiValues.length - 2];

    // MACD (12, 26, 9)
    const macdData = calculateMACD(closes, 12, 26, 9);
    const macdLine    = macdData.macd[macdData.macd.length - 1];
    const signalLine  = macdData.signal[macdData.signal.length - 1];
    const macdPrev    = macdData.macd[macdData.macd.length - 2];
    const signalPrev  = macdData.signal[macdData.signal.length - 2];

    // Bollinger Bands (20, 2)
    const bbData   = calculateBollingerBands(closes, 20, 2);
    const bbUpper  = bbData.upper[bbData.upper.length - 1];
    const bbLower  = bbData.lower[bbData.lower.length - 1];
    const bbMiddle = bbData.middle[bbData.middle.length - 1];

    // EMA court/long terme
    const ema20Values = calculateEMA(closes, 20);
    const ema50Values = calculateEMA(closes, 50);
    const ema20 = ema20Values[ema20Values.length - 1];
    const ema50 = ema50Values[ema50Values.length - 1];
    const ema20Prev = ema20Values[ema20Values.length - 2];
    const ema50Prev = ema50Values[ema50Values.length - 2];

    // Volume
    const avgVolume = volumes.slice(-20).reduce((a, b) => a + b, 0) / 20;
    const currentVolume = volumes[volumes.length - 1];
    const volumeRatio = currentVolume / avgVolume;

    // Variation 24h (approximation via dernières bougies)
    const price24hAgo = closes[closes.length - (24 * 4)] || closes[0]; // 4 bougies 15m = 1h
    const change24h = ((currentPrice - price24hAgo) / price24hAgo) * 100;

    // ── Détection des signaux ─────────────────────────────────────────────────

    const signals = [];
    let score = 0;

    // Signal RSI survendu/suracheté
    if (rsi < SCANNER_CONFIG.RSI_OVERSOLD) {
      signals.push(SIGNAL_TYPES.RSI_OVERSOLD);
      score += rsi < 25 ? 30 : 20; // Plus fort si RSI < 25
    } else if (rsi > SCANNER_CONFIG.RSI_OVERBOUGHT) {
      signals.push(SIGNAL_TYPES.RSI_OVERBOUGHT);
      score += rsi > 75 ? 25 : 15;
    }

    // Signal croisement MACD
    const macdCrossedBullish = macdPrev < signalPrev && macdLine > signalLine;
    const macdCrossedBearish = macdPrev > signalPrev && macdLine < signalLine;

    if (macdCrossedBullish) {
      signals.push(SIGNAL_TYPES.MACD_BULLISH);
      score += macdLine > 0 ? 25 : 15; // Plus fort si MACD positif
    } else if (macdCrossedBearish) {
      signals.push(SIGNAL_TYPES.MACD_BEARISH);
      score += macdLine < 0 ? 25 : 15;
    }

    // Signal Bollinger Bands
    if (currentPrice > bbUpper) {
      signals.push(SIGNAL_TYPES.BB_BREAKOUT_UP);
      score += 20;
    } else if (currentPrice < bbLower) {
      signals.push(SIGNAL_TYPES.BB_BREAKOUT_DOWN);
      score += 20;
    }

    // Signal spike volume
    if (volumeRatio >= SCANNER_CONFIG.VOLUME_SPIKE_MULTIPLIER) {
      signals.push(SIGNAL_TYPES.VOLUME_SPIKE);
      score += Math.min(15, (volumeRatio - 1) * 5); // Max 15 pts
    }

    // Signal croisement EMA (retournement de tendance)
    const emaCrossedBullish = ema20Prev < ema50Prev && ema20 > ema50;
    const emaCrossedBearish = ema20Prev > ema50Prev && ema20 < ema50;

    if (emaCrossedBullish || emaCrossedBearish) {
      signals.push(SIGNAL_TYPES.TREND_REVERSAL);
      score += 20;
    }

    // Signal opportunité DCA (RSI modéré + tendance baissière 24h)
    if (rsi > SCANNER_CONFIG.RSI_NEUTRAL_LOW && rsi < SCANNER_CONFIG.RSI_NEUTRAL_HIGH
        && change24h < -3 && change24h > -15) {
      signals.push(SIGNAL_TYPES.DCA_OPPORTUNITY);
      score += 15;
    }

    // Signal momentum fort (RSI élevé + MACD positif + EMA haussière)
    if (rsi > 55 && rsi < 70 && macdLine > signalLine && ema20 > ema50) {
      signals.push(SIGNAL_TYPES.STRONG_MOMENTUM);
      score += 20;
    }

    // ── Score final capé à 100 ────────────────────────────────────────────────
    score = Math.min(100, Math.round(score));

    return {
      symbol,
      price: currentPrice,
      change24h: parseFloat(change24h.toFixed(2)),
      rsi: parseFloat(rsi.toFixed(2)),
      macd: {
        line:   parseFloat(macdLine.toFixed(6)),
        signal: parseFloat(signalLine.toFixed(6)),
        histogram: parseFloat((macdLine - signalLine).toFixed(6))
      },
      bollinger: {
        upper:  parseFloat(bbUpper.toFixed(4)),
        middle: parseFloat(bbMiddle.toFixed(4)),
        lower:  parseFloat(bbLower.toFixed(4))
      },
      ema: {
        ema20: parseFloat(ema20.toFixed(4)),
        ema50: parseFloat(ema50.toFixed(4)),
        trend: ema20 > ema50 ? 'BULLISH' : 'BEARISH'
      },
      volume: {
        current: parseFloat(currentVolume.toFixed(2)),
        average: parseFloat(avgVolume.toFixed(2)),
        ratio:   parseFloat(volumeRatio.toFixed(2))
      },
      signals,
      score,
      analyzedAt: new Date().toISOString(),
      timeframe: SCANNER_CONFIG.PRIMARY_TIMEFRAME
    };

  } catch (err) {
    // Ignorer silencieusement les paires problématiques
    if (!err.message.includes('Invalid symbol') && !err.message.includes('Not Found')) {
      logger.warn(`[Scanner] Erreur analyse ${symbol}:`, err.message);
    }
    return null;
  }
}

// ─── SCAN COMPLET ─────────────────────────────────────────────────────────────

/**
 * Lance un scan complet sur toutes les paires sélectionnées
 * @returns {Array} Liste des opportunités détectées
 */
async function runScan() {
  if (scannerRunning) {
    logger.warn('[Scanner] Scan déjà en cours, ignoré');
    return [];
  }

  scannerRunning = true;
  const scanStart = Date.now();
  logger.info('[Scanner] ▶ Démarrage scan marché...');

  try {
    const pairs = await selectTopPairs();
    const opportunities = [];
    let analyzed = 0;

    // Analyser les paires par batch pour respecter la rate limit
    const BATCH_SIZE = 5;
    for (let i = 0; i < pairs.length; i += BATCH_SIZE) {
      const batch = pairs.slice(i, i + BATCH_SIZE);

      // Analyser le batch en parallèle
      const results = await Promise.allSettled(batch.map(symbol => analyzePair(symbol)));

      for (const result of results) {
        if (result.status === 'fulfilled' && result.value) {
          const analysis = result.value;
          analyzed++;

          // Garder seulement les signaux significatifs
          if (analysis.score >= SCANNER_CONFIG.MIN_SIGNAL_SCORE && analysis.signals.length > 0) {
            opportunities.push(analysis);
          }
        }
      }

      // Petite pause entre les batchs (rate limiting)
      if (i + BATCH_SIZE < pairs.length) {
        await sleep(500);
      }
    }

    // Trier par score décroissant
    opportunities.sort((a, b) => b.score - a.score);

    // Mettre à jour les stats
    const scanDuration = Date.now() - scanStart;
    scanStats.totalScans++;
    scanStats.totalSignals += opportunities.length;
    scanStats.lastScanAt = new Date().toISOString();
    scanStats.pairsScanned = analyzed;

    logger.info(`[Scanner] ✅ Scan terminé en ${scanDuration}ms — ${analyzed} paires analysées — ${opportunities.length} opportunités`);

    // Sauvegarder les résultats dans Firebase Realtime DB (pour accès rapide)
    await saveToRealtimeDB(opportunities);

    // Sauvegarder l'historique dans Firestore
    await saveToFirestore(opportunities, scanDuration);

    return opportunities;

  } catch (err) {
    logger.error('[Scanner] Erreur scan global:', err.message);
    return [];
  } finally {
    scannerRunning = false;
  }
}

// ─── SAUVEGARDE FIREBASE ──────────────────────────────────────────────────────

/**
 * Sauvegarde les opportunités dans Firebase Realtime DB (temps réel)
 */
async function saveToRealtimeDB(opportunities) {
  try {
    if (!rtdb) return;

    const snapshot = {
      opportunities: opportunities.slice(0, 20), // Top 20 seulement
      stats: scanStats,
      updatedAt: admin.database.ServerValue.TIMESTAMP
    };

    await rtdb.ref('scanner/latest').set(snapshot);
    logger.info('[Scanner] Résultats sauvegardés dans Realtime DB');

  } catch (err) {
    logger.warn('[Scanner] Erreur Realtime DB:', err.message);
  }
}

/**
 * Sauvegarde l'historique des scans dans Firestore
 */
async function saveToFirestore(opportunities, duration) {
  try {
    if (opportunities.length === 0) return;

    const scanRecord = {
      opportunities: opportunities.slice(0, 10).map(opp => ({
        symbol:   opp.symbol,
        price:    opp.price,
        score:    opp.score,
        signals:  opp.signals.map(s => s.label),
        rsi:      opp.rsi,
        change24h: opp.change24h,
        action:   opp.signals[0]?.action || 'WATCH'
      })),
      stats: {
        pairsScanned: scanStats.pairsScanned,
        opportunitiesFound: opportunities.length,
        durationMs: duration
      },
      createdAt: admin.firestore.FieldValue.serverTimestamp()
    };

    await db.collection('scanner_history').add(scanRecord);

  } catch (err) {
    logger.warn('[Scanner] Erreur Firestore historique:', err.message);
  }
}

// ─── SYSTÈME D'ALERTES ────────────────────────────────────────────────────────

/**
 * Génère des alertes Telegram pour les meilleures opportunités
 * @param {Array} opportunities - Liste triée par score
 * @param {Function} sendAlert - Callback pour envoyer un message Telegram
 * @param {Array} userIds - IDs des utilisateurs à notifier
 */
async function generateAlerts(opportunities, sendAlert, userIds = []) {
  if (!sendAlert || !userIds.length) return;

  const now = Date.now();
  const topOpportunities = opportunities.slice(0, 5); // Top 5 alertes max

  for (const opp of topOpportunities) {
    // Vérifier le cooldown pour cette paire
    const lastAlertTime = lastAlerts.get(opp.symbol) || 0;
    if (now - lastAlertTime < SCANNER_CONFIG.ALERT_COOLDOWN_MS) continue;

    // Construire le message d'alerte
    const message = formatAlertMessage(opp);

    // Envoyer à tous les utilisateurs actifs
    for (const userId of userIds) {
      try {
        await sendAlert(userId, message);
      } catch (err) {
        logger.warn(`[Scanner] Erreur envoi alerte à ${userId}:`, err.message);
      }
    }

    // Mettre à jour le cooldown
    lastAlerts.set(opp.symbol, now);
  }
}

/**
 * Formate un message d'alerte Telegram
 */
function formatAlertMessage(opp) {
  const topSignal = opp.signals[0];
  const otherSignals = opp.signals.slice(1);
  const action = topSignal?.action || 'WATCH';

  const actionEmojis = { BUY: '🟢', SELL: '🔴', WATCH: '👀', DCA: '💰' };
  const actionEmoji = actionEmojis[action] || '⚡';

  let msg = `${actionEmoji} *SIGNAL SCANNER — ${opp.symbol}*\n\n`;

  msg += `💲 Prix : \`${opp.price.toFixed(opp.price < 1 ? 6 : 2)} USDT\`\n`;
  msg += `📊 Variation 24h : ${opp.change24h >= 0 ? '+' : ''}${opp.change24h}%\n`;
  msg += `📈 RSI (${SCANNER_CONFIG.PRIMARY_TIMEFRAME}) : \`${opp.rsi}\`\n`;
  msg += `📉 Trend EMA : ${opp.ema.trend === 'BULLISH' ? '↗️ Haussière' : '↘️ Baissière'}\n`;
  msg += `💹 Volume : x${opp.volume.ratio.toFixed(1)} vs moyenne\n\n`;

  msg += `🎯 *Signaux détectés :*\n`;
  msg += `${topSignal?.emoji || '⚡'} ${topSignal?.label || 'Signal'}\n`;
  for (const s of otherSignals) {
    msg += `${s.emoji} ${s.label}\n`;
  }

  msg += `\n⭐ Score : *${opp.score}/100*\n`;
  msg += `🕐 Timeframe : ${opp.timeframe}\n`;
  msg += `\n⚠️ _Signal informatif — pas un conseil financier_`;

  return msg;
}

// ─── DÉMARRAGE / ARRÊT DU SCANNER ────────────────────────────────────────────

/**
 * Démarre le scanner automatique (cron toutes les 5 minutes)
 * @param {Function} onOpportunities - Callback appelé avec les opportunités détectées
 */
async function startScanner(onOpportunities = null) {
  if (scanInterval) {
    logger.warn('[Scanner] Scanner déjà démarré');
    return;
  }

  logger.info('[Scanner] 🚀 Démarrage du scanner de marché...');

  // Premier scan immédiat
  const initialOpps = await runScan();
  if (onOpportunities && initialOpps.length > 0) {
    await onOpportunities(initialOpps);
  }

  // Scan périodique
  scanInterval = setInterval(async () => {
    try {
      const opps = await runScan();
      if (onOpportunities && opps.length > 0) {
        await onOpportunities(opps);
      }
    } catch (err) {
      logger.error('[Scanner] Erreur scan périodique:', err.message);
    }
  }, SCANNER_CONFIG.SCAN_INTERVAL_MS);

  logger.info(`[Scanner] ✅ Scanner actif — scan toutes les ${SCANNER_CONFIG.SCAN_INTERVAL_MS / 60000} minutes`);
}

/**
 * Arrête le scanner
 */
function stopScanner() {
  if (scanInterval) {
    clearInterval(scanInterval);
    scanInterval = null;
    logger.info('[Scanner] ⏹ Scanner arrêté');
  }
}

// ─── GETTERS PUBLICS ──────────────────────────────────────────────────────────

/**
 * Récupère les dernières opportunités depuis Firebase Realtime DB
 */
async function getLatestOpportunities() {
  try {
    if (!rtdb) return [];

    const snapshot = await rtdb.ref('scanner/latest/opportunities').once('value');
    return snapshot.val() || [];

  } catch (err) {
    logger.warn('[Scanner] Erreur lecture Realtime DB:', err.message);
    return [];
  }
}

/**
 * Récupère les statistiques du scanner
 */
function getScannerStats() {
  return {
    ...scanStats,
    isRunning: !!scanInterval,
    isScanningNow: scannerRunning,
    config: {
      scanIntervalMin: SCANNER_CONFIG.SCAN_INTERVAL_MS / 60000,
      minScore: SCANNER_CONFIG.MIN_SIGNAL_SCORE,
      minVolume: SCANNER_CONFIG.MIN_VOLUME_USDT,
      timeframe: SCANNER_CONFIG.PRIMARY_TIMEFRAME
    }
  };
}

/**
 * Analyse une paire spécifique à la demande
 * @param {string} symbol - Ex: "BTC/USDT"
 */
async function scanSinglePair(symbol) {
  logger.info(`[Scanner] Analyse manuelle : ${symbol}`);
  const result = await analyzePair(symbol);
  if (!result) throw new Error(`Impossible d'analyser ${symbol}`);
  return result;
}

/**
 * Formate un résultat en texte lisible pour Telegram
 */
function formatScanResult(opp) {
  if (!opp) return '❌ Aucune donnée disponible';

  const trendArrow = opp.ema.trend === 'BULLISH' ? '↗️' : '↘️';
  const rsiStatus = opp.rsi < 30 ? '🟢 Survendu' : opp.rsi > 70 ? '🔴 Suracheté' : '🟡 Neutre';

  let text = `📊 *Analyse ${opp.symbol}*\n`;
  text += `━━━━━━━━━━━━━━━━━\n`;
  text += `💲 Prix : \`${opp.price}\` USDT\n`;
  text += `📉 RSI : \`${opp.rsi}\` — ${rsiStatus}\n`;
  text += `📈 MACD : \`${opp.macd.histogram > 0 ? '+' : ''}${opp.macd.histogram.toFixed(6)}\`\n`;
  text += `📊 Bollinger : ${opp.price > opp.bollinger.upper ? '🔴 Au-dessus' : opp.price < opp.bollinger.lower ? '🟢 En-dessous' : '🟡 Dans la bande'}\n`;
  text += `📉 EMA Trend : ${trendArrow} ${opp.ema.trend}\n`;
  text += `💹 Volume : x${opp.volume.ratio.toFixed(2)} (${opp.volume.ratio >= 2 ? '⚡ Spike!' : 'Normal'})\n`;
  text += `📅 Change 24h : ${opp.change24h >= 0 ? '+' : ''}${opp.change24h}%\n`;
  text += `━━━━━━━━━━━━━━━━━\n`;

  if (opp.signals.length > 0) {
    text += `🎯 *Signaux (${opp.score}/100) :*\n`;
    for (const s of opp.signals) {
      text += `${s.emoji} ${s.label}\n`;
    }
  } else {
    text += `😴 Aucun signal fort détecté\n`;
  }

  text += `\n_Timeframe : ${opp.timeframe} — ${new Date(opp.analyzedAt).toLocaleTimeString('fr-FR')}_`;
  return text;
}

// ─── UTILITAIRES ──────────────────────────────────────────────────────────────

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// ─── EXPORTS ──────────────────────────────────────────────────────────────────

module.exports = {
  // Cycle de vie
  startScanner,
  stopScanner,

  // Scans
  runScan,
  scanSinglePair,

  // Alertes
  generateAlerts,

  // Getters
  getLatestOpportunities,
  getScannerStats,

  // Formatage
  formatScanResult,
  formatAlertMessage,

  // Constantes exposées
  SIGNAL_TYPES,
  SCANNER_CONFIG
};