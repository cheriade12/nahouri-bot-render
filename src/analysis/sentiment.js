// ============================================================
// src/analysis/sentiment.js — Nahouri Bot v5.0
// Analyse sentiment marché — Fear & Greed + CoinGecko
// CommonJS UNIQUEMENT
// ============================================================

'use strict';

const axios  = require('axios');
const logger = require('../utils/logger');

// ─── Configuration ─────────────────────────────────────────────────────────
const SENTIMENT_CONFIG = {
  fearGreedUrl:   'https://api.alternative.me/fng/?limit=1',
  coinGeckoUrl:   'https://api.coingecko.com/api/v3',
  cacheDuration:  15 * 60 * 1000, // 15 minutes cache
  topCoins:       ['bitcoin', 'ethereum', 'binancecoin', 'solana', 'ripple'],
};

// ─── Cache interne ─────────────────────────────────────────────────────────
let cache = {
  fearGreed:  null,
  coinGecko:  null,
  lastUpdate: 0,
};

// ─── Fear & Greed Index ────────────────────────────────────────────────────
async function getFearGreedIndex() {
  try {
    const response = await axios.get(SENTIMENT_CONFIG.fearGreedUrl, { timeout: 5000 });
    const data     = response.data.data[0];

    const value      = parseInt(data.value);
    const label      = data.value_classification;
    const timestamp  = data.timestamp;

    // Interprétation trading
    const signal = value <= 25 ? 'EXTREME_FEAR'   // Opportunité achat
                 : value <= 45 ? 'FEAR'            // Tendance baissière
                 : value <= 55 ? 'NEUTRAL'         // Attendre
                 : value <= 75 ? 'GREED'           // Tendance haussière
                 :               'EXTREME_GREED';  // Attention surachat

    const tradingAdvice = value <= 25 ? '🟢 Zone achat — marché en panique'
                        : value <= 45 ? '🟡 Prudence — sentiment négatif'
                        : value <= 55 ? '⚪ Neutre — attendre confirmation'
                        : value <= 75 ? '🟠 Optimisme — surveiller retournement'
                        :               '🔴 Surachat — risque de correction';

    return { value, label, signal, tradingAdvice, timestamp };
  } catch (err) {
    logger.error(`[Sentiment] Fear & Greed error: ${err.message}`);
    return null;
  }
}

// ─── Données marché CoinGecko ──────────────────────────────────────────────
async function getCoinGeckoData() {
  try {
    // Données globales du marché
    const [globalRes, coinsRes] = await Promise.all([
      axios.get(`${SENTIMENT_CONFIG.coinGeckoUrl}/global`, { timeout: 8000 }),
      axios.get(`${SENTIMENT_CONFIG.coinGeckoUrl}/coins/markets`, {
        timeout: 8000,
        params: {
          vs_currency:           'usd',
          ids:                   SENTIMENT_CONFIG.topCoins.join(','),
          order:                 'market_cap_desc',
          per_page:              5,
          page:                  1,
          sparkline:             false,
          price_change_percentage: '24h,7d',
        },
      }),
    ]);

    const global = globalRes.data.data;
    const coins  = coinsRes.data;

    // Calcul sentiment global basé sur variations 24h
    const avgChange24h = coins.reduce((sum, c) => sum + (c.price_change_percentage_24h || 0), 0) / coins.length;
    const bullCount    = coins.filter(c => (c.price_change_percentage_24h || 0) > 0).length;

    const marketSentiment = avgChange24h > 3  ? 'TRÈS HAUSSIER 🟢'
                          : avgChange24h > 0  ? 'HAUSSIER 🟢'
                          : avgChange24h > -3 ? 'BAISSIER 🔴'
                          :                    'TRÈS BAISSIER 🔴';

    return {
      totalMarketCap:      global.total_market_cap?.usd || 0,
      totalVolume24h:      global.total_volume?.usd || 0,
      btcDominance:        global.market_cap_percentage?.btc || 0,
      ethDominance:        global.market_cap_percentage?.eth || 0,
      activeCryptocurrencies: global.active_cryptocurrencies || 0,
      marketCapChangePercent: global.market_cap_change_percentage_24h_usd || 0,
      avgChange24h:        parseFloat(avgChange24h.toFixed(2)),
      bullCount,
      bearCount:           coins.length - bullCount,
      marketSentiment,
      coins: coins.map(c => ({
        id:         c.id,
        symbol:     c.symbol.toUpperCase(),
        name:       c.name,
        price:      c.current_price,
        change24h:  parseFloat((c.price_change_percentage_24h || 0).toFixed(2)),
        change7d:   parseFloat((c.price_change_percentage_7d_in_currency || 0).toFixed(2)),
        marketCap:  c.market_cap,
        volume24h:  c.total_volume,
      })),
    };
  } catch (err) {
    logger.error(`[Sentiment] CoinGecko error: ${err.message}`);
    return null;
  }
}

// ─── Analyse complète du sentiment ────────────────────────────────────────
async function getFullSentiment() {
  try {
    // Utiliser le cache si récent
    const now = Date.now();
    if (cache.fearGreed && cache.coinGecko && (now - cache.lastUpdate) < SENTIMENT_CONFIG.cacheDuration) {
      logger.debug('[Sentiment] Données depuis cache');
      return buildSentimentReport(cache.fearGreed, cache.coinGecko);
    }

    // Récupérer les données fraîches
    const [fearGreed, coinGecko] = await Promise.all([
      getFearGreedIndex(),
      getCoinGeckoData(),
    ]);

    // Mettre à jour le cache
    if (fearGreed) cache.fearGreed = fearGreed;
    if (coinGecko) cache.coinGecko = coinGecko;
    cache.lastUpdate = now;

    return buildSentimentReport(
      fearGreed || cache.fearGreed,
      coinGecko || cache.coinGecko
    );
  } catch (err) {
    logger.error(`[Sentiment] getFullSentiment: ${err.message}`);
    return null;
  }
}

// ─── Construction du rapport sentiment ────────────────────────────────────
function buildSentimentReport(fearGreed, coinGecko) {
  if (!fearGreed && !coinGecko) return null;

  // Score global sentiment (0-100)
  let sentimentScore = 50; // neutre par défaut

  if (fearGreed) {
    sentimentScore = fearGreed.value;
  }

  if (coinGecko) {
    // Ajustement basé sur la performance du marché
    const marketAdj = Math.min(Math.max(coinGecko.avgChange24h * 5, -20), 20);
    sentimentScore  = Math.min(Math.max(sentimentScore + marketAdj, 0), 100);
  }

  // Signal trading global
  const tradingSignal = sentimentScore <= 25 ? 'ACHETER'
                      : sentimentScore >= 75 ? 'PRUDENCE'
                      :                        'NEUTRE';

  return {
    sentimentScore:  Math.round(sentimentScore),
    tradingSignal,
    fearGreed:       fearGreed || null,
    market:          coinGecko  || null,
    summary:         buildSummary(sentimentScore, fearGreed, coinGecko),
    timestamp:       Date.now(),
  };
}

// ─── Résumé texte pour Telegram ───────────────────────────────────────────
function buildSummary(score, fearGreed, coinGecko) {
  const lines = [];

  lines.push(`📊 *Sentiment Global : ${score}/100*`);

  if (fearGreed) {
    lines.push(`😨 Fear & Greed : *${fearGreed.value}* — ${fearGreed.label}`);
    lines.push(`💡 ${fearGreed.tradingAdvice}`);
  }

  if (coinGecko) {
    lines.push(`📈 Marché 24h : *${coinGecko.marketSentiment}*`);
    lines.push(`🏆 BTC Dominance : *${coinGecko.btcDominance.toFixed(1)}%*`);
    lines.push(`💰 Cap totale : *$${(coinGecko.totalMarketCap / 1e12).toFixed(2)}T*`);
    lines.push(`📊 Volume 24h : *$${(coinGecko.totalVolume24h / 1e9).toFixed(1)}B*`);

    if (coinGecko.coins && coinGecko.coins.length > 0) {
      lines.push('\n*Top 5 Cryptos :*');
      coinGecko.coins.forEach(c => {
        const emoji = c.change24h >= 0 ? '🟢' : '🔴';
        lines.push(`${emoji} ${c.symbol}: $${c.price.toLocaleString()} (${c.change24h > 0 ? '+' : ''}${c.change24h}%)`);
      });
    }
  }

  return lines.join('\n');
}

// ─── Sentiment rapide (pour signaux) ──────────────────────────────────────
async function getQuickSentiment() {
  try {
    const fg = await getFearGreedIndex();
    if (!fg) return { score: 50, signal: 'NEUTRE', bullish: false };

    return {
      score:   fg.value,
      signal:  fg.signal,
      bullish: fg.value < 40,   // Peur = opportunité haussière
      bearish: fg.value > 70,   // Avidité = risque baissier
      label:   fg.label,
    };
  } catch (err) {
    logger.error(`[Sentiment] getQuickSentiment: ${err.message}`);
    return { score: 50, signal: 'NEUTRE', bullish: false };
  }
}

// ─── Invalider le cache manuellement ──────────────────────────────────────
function invalidateCache() {
  cache = { fearGreed: null, coinGecko: null, lastUpdate: 0 };
  logger.info('[Sentiment] Cache invalidé');
}

module.exports = {
  getFullSentiment,
  getQuickSentiment,
  getFearGreedIndex,
  getCoinGeckoData,
  invalidateCache,
  SENTIMENT_CONFIG,
};