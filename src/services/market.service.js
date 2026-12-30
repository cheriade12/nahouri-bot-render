'use strict';

/**
 * src/services/market.service.js
 * Nahouri Bot v7.0 — Données marché
 * data-api.binance.vision (principal, sans géoblocage) + CoinGecko (fallback)
 */

const axios  = require('axios');
const logger = require('../utils/logger');

const BINANCE_BASE   = 'https://data-api.binance.vision/api/v3';
const COINGECKO_BASE = 'https://api.coingecko.com/api/v3';

// ─── Cache en mémoire ─────────────────────────────────────────────────────────
const _cache = {};
const CACHE_TTL = 60 * 1000;

function _getCached(key) {
  const entry = _cache[key];
  if (!entry) return null;
  if (Date.now() - entry.ts > CACHE_TTL) { delete _cache[key]; return null; }
  return entry.data;
}

function _setCache(key, data) {
  _cache[key] = { data, ts: Date.now() };
}

// ─── Map paires ───────────────────────────────────────────────────────────────
const BINANCE_SYMBOLS = {
  'BTC/USDT': 'BTCUSDT',
  'ETH/USDT': 'ETHUSDT',
  'BNB/USDT': 'BNBUSDT',
  'SOL/USDT': 'SOLUSDT',
  'XRP/USDT': 'XRPUSDT',
  'ADA/USDT': 'ADAUSDT',
};

const COINGECKO_IDS = {
  'BTC/USDT': 'bitcoin',
  'ETH/USDT': 'ethereum',
  'BNB/USDT': 'binancecoin',
  'SOL/USDT': 'solana',
  'XRP/USDT': 'ripple',
  'ADA/USDT': 'cardano',
};

const BINANCE_INTERVALS = {
  '1m': '1m', '5m': '5m', '15m': '15m',
  '1h': '1h', '4h': '4h', '1d':  '1d',
};

// ─── Prix actuel + variation 24h ─────────────────────────────────────────────
async function getCurrentPrice(symbol) {
  const cacheKey = `price_${symbol}`;
  const cached   = _getCached(cacheKey);
  if (cached) return cached;

  try {
    const binanceSymbol = BINANCE_SYMBOLS[symbol];
    if (!binanceSymbol) throw new Error(`Paire inconnue : ${symbol}`);

    const [tickerRes, statsRes] = await Promise.all([
      axios.get(`${BINANCE_BASE}/ticker/price?symbol=${binanceSymbol}`, { timeout: 8000 }),
      axios.get(`${BINANCE_BASE}/ticker/24hr?symbol=${binanceSymbol}`,  { timeout: 8000 }),
    ]);

    const result = {
      symbol,
      price:     parseFloat(tickerRes.data.price),
      change24h: parseFloat(statsRes.data.priceChangePercent),
      volume24h: parseFloat(statsRes.data.quoteVolume),
      high24h:   parseFloat(statsRes.data.highPrice),
      low24h:    parseFloat(statsRes.data.lowPrice),
    };

    _setCache(cacheKey, result);
    return result;
  } catch (err) {
    logger.warn(`[market] Binance Vision price ${symbol}: ${err.message} — fallback CoinGecko`);
  }

  // Fallback CoinGecko
  try {
    const id = COINGECKO_IDS[symbol];
    if (!id) return null;
    const res = await axios.get(
      `${COINGECKO_BASE}/simple/price?ids=${id}&vs_currencies=usd&include_24hr_change=true&include_24hr_vol=true`,
      { timeout: 8000 }
    );
    const d = res.data[id];
    if (!d) return null;
    const result = {
      symbol,
      price:     d.usd,
      change24h: d.usd_24h_change || 0,
      volume24h: d.usd_24h_vol    || 0,
      high24h:   null,
      low24h:    null,
    };
    _setCache(cacheKey, result);
    return result;
  } catch (err) {
    logger.error(`[market] CoinGecko price ${symbol}: ${err.message}`);
    return null;
  }
}

// ─── Bougies OHLCV ────────────────────────────────────────────────────────────
async function getOHLCV(symbol, timeframe = '1h', limit = 50) {
  const cacheKey = `ohlcv_${symbol}_${timeframe}`;
  const cached   = _getCached(cacheKey);
  if (cached) return cached;

  try {
    const binanceSymbol = BINANCE_SYMBOLS[symbol];
    if (!binanceSymbol) throw new Error(`Paire inconnue : ${symbol}`);

    const interval = BINANCE_INTERVALS[timeframe] || '1h';
    const res = await axios.get(
      `${BINANCE_BASE}/klines?symbol=${binanceSymbol}&interval=${interval}&limit=${limit}`,
      { timeout: 10000 }
    );

    const candles = res.data.map(c => ({
      timestamp: c[0],
      open:      parseFloat(c[1]),
      high:      parseFloat(c[2]),
      low:       parseFloat(c[3]),
      close:     parseFloat(c[4]),
      volume:    parseFloat(c[5]),
    }));

    _setCache(cacheKey, candles);
    return candles;
  } catch (err) {
    logger.warn(`[market] Binance Vision OHLCV ${symbol}: ${err.message} — fallback CoinGecko`);
  }

  // Fallback CoinGecko
  try {
    const id   = COINGECKO_IDS[symbol];
    if (!id) return null;
    const days = timeframe === '1d' ? Math.min(limit, 90) : 1;
    const res  = await axios.get(
      `${COINGECKO_BASE}/coins/${id}/ohlc?vs_currency=usd&days=${days}`,
      { timeout: 10000 }
    );
    const candles = res.data.slice(-limit).map(c => ({
      timestamp: c[0], open: c[1], high: c[2], low: c[3], close: c[4], volume: 0,
    }));
    if (!candles.length) return null;
    _setCache(cacheKey, candles);
    return candles;
  } catch (err) {
    logger.error(`[market] CoinGecko OHLCV ${symbol}: ${err.message}`);
    return null;
  }
}

// ─── Prix de plusieurs paires en un seul appel ────────────────────────────────
async function getMultiplePrices(symbols) {
  const cacheKey = `multi_${symbols.sort().join('_')}`;
  const cached   = _getCached(cacheKey);
  if (cached) return cached;

  try {
    const res = await axios.get(`${BINANCE_BASE}/ticker/24hr`, { timeout: 10000 });
    const result = {};
    symbols.forEach(sym => {
      const binanceSymbol = BINANCE_SYMBOLS[sym];
      if (!binanceSymbol) return;
      const ticker = res.data.find(t => t.symbol === binanceSymbol);
      if (ticker) {
        result[sym] = {
          symbol:    sym,
          price:     parseFloat(ticker.lastPrice),
          change24h: parseFloat(ticker.priceChangePercent),
          volume24h: parseFloat(ticker.quoteVolume),
        };
      }
    });
    _setCache(cacheKey, result);
    return result;
  } catch (err) {
    logger.warn(`[market] Binance Vision getMultiplePrices: ${err.message} — fallback CoinGecko`);
  }

  // Fallback CoinGecko
  try {
    const ids = symbols.map(s => COINGECKO_IDS[s]).filter(Boolean).join(',');
    const res = await axios.get(
      `${COINGECKO_BASE}/simple/price?ids=${ids}&vs_currencies=usd&include_24hr_change=true&include_24hr_vol=true`,
      { timeout: 8000 }
    );
    const result = {};
    symbols.forEach(sym => {
      const id = COINGECKO_IDS[sym];
      const d  = res.data[id];
      if (d) {
        result[sym] = {
          symbol:    sym,
          price:     d.usd,
          change24h: d.usd_24h_change || 0,
          volume24h: d.usd_24h_vol    || 0,
        };
      }
    });
    _setCache(cacheKey, result);
    return result;
  } catch (err) {
    logger.error(`[market] CoinGecko getMultiplePrices: ${err.message}`);
    return {};
  }
}

// ─── Fear & Greed Index ───────────────────────────────────────────────────────
async function getFearGreedIndex() {
  const cacheKey = 'fear_greed';
  const cached   = _getCached(cacheKey);
  if (cached) return cached;

  try {
    const res    = await axios.get('https://api.alternative.me/fng/?limit=1', { timeout: 6000 });
    const d      = res.data.data[0];
    const result = { value: parseInt(d.value), label: d.value_classification };
    _setCache(cacheKey, result);
    return result;
  } catch (err) {
    logger.warn(`[market.service] getFearGreedIndex: ${err.message}`);
    return { value: 50, label: 'Neutral' };
  }
}

// ─── Carnet d'ordres ─────────────────────────────────────────────────────────
async function getOrderBook(symbol, limit = 10) {
  try {
    const binanceSymbol = BINANCE_SYMBOLS[symbol];
    if (!binanceSymbol) return null;
    const res = await axios.get(
      `${BINANCE_BASE}/depth?symbol=${binanceSymbol}&limit=${limit}`,
      { timeout: 8000 }
    );
    return {
      bids: res.data.bids.map(b => ({ price: parseFloat(b[0]), qty: parseFloat(b[1]) })),
      asks: res.data.asks.map(a => ({ price: parseFloat(a[0]), qty: parseFloat(a[1]) })),
    };
  } catch (err) {
    logger.error(`[market.service] getOrderBook ${symbol}: ${err.message}`);
    return { bids: [], asks: [] };
  }
}

module.exports = {
  getCurrentPrice,
  getOHLCV,
  getMultiplePrices,
  getFearGreedIndex,
  getOrderBook,
  BINANCE_SYMBOLS,
};
