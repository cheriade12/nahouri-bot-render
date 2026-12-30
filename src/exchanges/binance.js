'use strict';

// ============================================================
// src/exchanges/binance.js — Nahouri Bot v5.1
// BinanceClient (user) + OwnerBinanceClient (admin) + API publique
// CommonJS | CCXT | WebSocket prix temps réel
//
// v5.1 : fix parsing symbole WebSocket (endsWith au lieu de replace)
// ============================================================

const ccxt   = require('ccxt');
const logger = require('../utils/logger');

// ─── Import sécurisé de decrypt ───────────────────────────────
let decrypt;
try {
  ({ decrypt } = require('../utils/crypto-utils'));
} catch (_) {
  decrypt = (v) => v;
}

function safeDecrypt(value) {
  if (!value) return value;
  try {
    const result = decrypt(value);
    return result || value;
  } catch (_) {
    return value;
  }
}

// ─── Paires majeures (fallback si Binance inaccessible) ──────
const MAJOR_PAIRS = [
  'BTC/USDT', 'ETH/USDT', 'BNB/USDT', 'SOL/USDT',
  'XRP/USDT', 'ADA/USDT', 'DOGE/USDT', 'AVAX/USDT',
  'DOT/USDT', 'MATIC/USDT', 'LINK/USDT', 'UNI/USDT',
  'LTC/USDT', 'ATOM/USDT', 'FIL/USDT', 'NEAR/USDT',
];

// ─── WebSocket prix temps réel (cache partagé) ───────────────
const priceCache = {};
let   wsActive   = false;

/**
 * Démarre un flux WebSocket Binance pour les paires majeures.
 * Met à jour priceCache en temps réel.
 * Appelé une seule fois par scheduler.js au démarrage.
 */
function startPriceStream(pairs = MAJOR_PAIRS) {
  if (wsActive) return;
  wsActive = true;

  const symbols = pairs.map(p => p.replace('/', '').toLowerCase() + '@miniTicker');
  const url     = `wss://stream.binance.com:9443/stream?streams=${symbols.join('/')}`;

  let ws;

  function connect() {
    try {
      const WebSocket = require('ws');
      ws = new WebSocket(url);

      ws.on('message', (raw) => {
        try {
          const { data } = JSON.parse(raw.toString());
          if (!data || !data.s || !data.c) return;

          // [v5.1 FIX] Parsing robuste : endsWith au lieu de replace
          // ex: 'BTCUSDT' → 'BTC/USDT', ignore les non-USDT
          const s = data.s;
          if (!s.endsWith('USDT')) return;
          const symbol = s.slice(0, -4) + '/USDT';

          priceCache[symbol] = { price: parseFloat(data.c), ts: Date.now() };
        } catch (_) {}
      });

      ws.on('open',  () => logger.info('🔌 WebSocket Binance connecté — prix temps réel actif'));
      ws.on('error', (e) => logger.error('WebSocket Binance erreur:', e.message));
      ws.on('close', () => {
        logger.warn('⚠️ WebSocket Binance fermé — reconnexion dans 5s');
        setTimeout(connect, 5000);
      });

    } catch (e) {
      logger.error('startPriceStream: module ws manquant ou erreur:', e.message);
    }
  }

  connect();
}

/**
 * Prix depuis le cache WebSocket (< 10s) ou REST en fallback.
 * @param {string} symbol — ex : 'BTC/USDT'
 * @returns {Promise<number|null>}
 */
async function getLivePrice(symbol) {
  const cached = priceCache[symbol];
  if (cached && Date.now() - cached.ts < 10000) {
    return cached.price;
  }
  return getPublicPrice(symbol);
}

// ─── CLIENT UTILISATEUR ───────────────────────────────────────
class BinanceClient {
  constructor(encryptedApiKey, encryptedSecret) {
    const apiKey = safeDecrypt(encryptedApiKey);
    const secret = safeDecrypt(encryptedSecret);

    if (!apiKey || !secret) {
      throw new Error('Clés Binance manquantes ou invalides');
    }

    this.exchange = new ccxt.binance({
      apiKey,
      secret,
      options:         { defaultType: 'spot' },
      enableRateLimit: true,
    });
  }

  // ── Solde USDT uniquement ──────────────────────────────────
  async getBalance() {
    try {
      const bal = await this.exchange.fetchBalance();
      return bal.USDT || { free: 0, total: 0, used: 0 };
    } catch (e) {
      logger.error('BinanceClient.getBalance:', e.message);
      return { free: 0, total: 0, used: 0 };
    }
  }

  // ── Tous les actifs avec solde > 0 ────────────────────────
  async getFullBalance() {
    try {
      const bal    = await this.exchange.fetchBalance();
      const result = {};
      for (const [asset, total] of Object.entries(bal.total || {})) {
        if (total > 0) {
          result[asset] = {
            free:  bal.free[asset]  || 0,
            used:  bal.used[asset]  || 0,
            total,
          };
        }
      }
      return result;
    } catch (e) {
      logger.error('BinanceClient.getFullBalance:', e.message);
      return {};
    }
  }

  // ── Valeur totale du portefeuille en USDT ─────────────────
  async getTotalPortfolioValue() {
    try {
      const balances = await this.getFullBalance();
      let total      = 0;

      for (const [asset, data] of Object.entries(balances)) {
        if (asset === 'USDT') {
          total += data.total;
          continue;
        }
        const symbol = asset + '/USDT';
        const price  = await getLivePrice(symbol);
        if (price) total += data.total * price;
      }

      return parseFloat(total.toFixed(2));
    } catch (e) {
      logger.error('BinanceClient.getTotalPortfolioValue:', e.message);
      return 0;
    }
  }

  // ── Prix d'une paire (WS cache puis REST) ─────────────────
  async getPrice(symbol) {
    try {
      return await getLivePrice(symbol);
    } catch (e) {
      logger.error('BinanceClient.getPrice:', e.message);
      return null;
    }
  }

  // ── Création d'ordre market ou limit ──────────────────────
  async createOrder(symbol, side, amount, price = null) {
    try {
      const type = price ? 'limit' : 'market';
      logger.info(`📤 Ordre ${type} ${side} ${amount} ${symbol}${price ? ' @ ' + price : ''}`);
      const order = await this.exchange.createOrder(symbol, type, side, amount, price);
      logger.info(`✅ Ordre exécuté : ${order.id} (statut: ${order.status})`);
      return order;
    } catch (e) {
      logger.error('BinanceClient.createOrder:', e.message);
      return null;
    }
  }

  // ── Ordres ouverts ────────────────────────────────────────
  async getOpenOrders(symbol = undefined) {
    try {
      return await this.exchange.fetchOpenOrders(symbol);
    } catch (e) {
      logger.error('BinanceClient.getOpenOrders:', e.message);
      return [];
    }
  }

  // ── Annulation d'un ordre ─────────────────────────────────
  async cancelOrder(orderId, symbol) {
    try {
      const result = await this.exchange.cancelOrder(orderId, symbol);
      logger.info(`🚫 Ordre ${orderId} annulé`);
      return result;
    } catch (e) {
      logger.error('BinanceClient.cancelOrder:', e.message);
      return null;
    }
  }

  // ── Annule tous les ordres ouverts sur une paire ──────────
  async cancelAllOrders(symbol) {
    try {
      const open    = await this.getOpenOrders(symbol);
      const results = [];
      for (const order of open) {
        const r = await this.cancelOrder(order.id, symbol);
        if (r) results.push(r);
      }
      logger.info(`🚫 ${results.length} ordres annulés sur ${symbol}`);
      return results;
    } catch (e) {
      logger.error('BinanceClient.cancelAllOrders:', e.message);
      return [];
    }
  }

  // ── Récupère un ordre spécifique ──────────────────────────
  async getOrder(orderId, symbol) {
    try {
      return await this.exchange.fetchOrder(orderId, symbol);
    } catch (e) {
      logger.error('BinanceClient.getOrder:', e.message);
      return null;
    }
  }

  // ── Historique des trades fermés ──────────────────────────
  async getTradeHistory(symbol, limit = 50) {
    try {
      return await this.exchange.fetchMyTrades(symbol, undefined, limit);
    } catch (e) {
      logger.error('BinanceClient.getTradeHistory:', e.message);
      return [];
    }
  }

  // ── Données OHLCV (bougies) ───────────────────────────────
  async getOHLCV(symbol, timeframe = '1h', limit = 100) {
    try {
      return await this.exchange.fetchOHLCV(symbol, timeframe, undefined, limit);
    } catch (e) {
      logger.error('BinanceClient.getOHLCV:', e.message);
      return [];
    }
  }

  // ── Carnet d'ordres (top N bid/ask) ──────────────────────
  async getOrderBook(symbol, depth = 5) {
    try {
      return await this.exchange.fetchOrderBook(symbol, depth);
    } catch (e) {
      logger.error('BinanceClient.getOrderBook:', e.message);
      return { bids: [], asks: [] };
    }
  }

  // ── Stats 24h ─────────────────────────────────────────────
  async get24hStats(symbol) {
    try {
      const ticker = await this.exchange.fetchTicker(symbol);
      return {
        symbol,
        price:         ticker.last,
        change:        ticker.change,
        changePercent: ticker.percentage,
        high:          ticker.high,
        low:           ticker.low,
        volume:        ticker.baseVolume,
        quoteVolume:   ticker.quoteVolume,
      };
    } catch (e) {
      logger.error('BinanceClient.get24hStats:', e.message);
      return null;
    }
  }

  // ── Test de connexion (validation des clés) ───────────────
  async testConnection() {
    try {
      await this.exchange.fetchBalance();
      logger.info('✅ Connexion Binance user validée');
      return { success: true };
    } catch (e) {
      logger.error('BinanceClient.testConnection:', e.message);
      const msg = e.message.includes('Invalid API-key')
        ? 'Clé API invalide — vérifiez votre API Key Binance'
        : e.message.includes('Signature')
        ? 'Secret Key invalide — vérifiez votre Secret Key Binance'
        : e.message.includes('IP')
        ? 'IP non autorisée — désactivez la restriction IP sur Binance'
        : 'Erreur de connexion : ' + e.message;
      return { success: false, error: msg };
    }
  }

  // ── Calcul P&L d'une position ouverte ─────────────────────
  async calcPnL(symbol, entryPrice, qty) {
    try {
      const currentPrice = await this.getPrice(symbol);
      if (!currentPrice) return null;
      const pnl        = (currentPrice - entryPrice) * qty;
      const pnlPercent = ((currentPrice - entryPrice) / entryPrice) * 100;
      return {
        currentPrice,
        entryPrice,
        qty,
        pnl:        parseFloat(pnl.toFixed(4)),
        pnlPercent: parseFloat(pnlPercent.toFixed(2)),
      };
    } catch (e) {
      logger.error('BinanceClient.calcPnL:', e.message);
      return null;
    }
  }
}

// ─── CLIENT OWNER (clés .env — jamais chiffrées) ─────────────
class OwnerBinanceClient {
  constructor() {
    const apiKey = process.env.OWNER_BINANCE_API_KEY
                || process.env.BINANCE_API_KEY;
    const secret = process.env.OWNER_BINANCE_SECRET
                || process.env.BINANCE_SECRET_KEY;

    if (!apiKey || !secret) {
      throw new Error('BINANCE_API_KEY / BINANCE_SECRET_KEY manquants dans les variables d\'environnement');
    }

    this.exchange = new ccxt.binance({
      apiKey,
      secret,
      options:         { defaultType: 'spot' },
      enableRateLimit: true,
    });
  }

  async getUsdtBalance() {
    try {
      const bal = await this.exchange.fetchBalance();
      return bal.USDT?.total || 0;
    } catch (e) {
      logger.error('OwnerClient.getUsdtBalance:', e.message);
      return 0;
    }
  }

  async getFullBalance() {
    try {
      const bal    = await this.exchange.fetchBalance();
      const result = {};
      for (const [asset, total] of Object.entries(bal.total || {})) {
        if (total > 0) {
          result[asset] = { free: bal.free[asset] || 0, total };
        }
      }
      return result;
    } catch (e) {
      logger.error('OwnerClient.getFullBalance:', e.message);
      return {};
    }
  }

  async createOrder(symbol, side, amount, price = null) {
    try {
      const type = price ? 'limit' : 'market';
      return await this.exchange.createOrder(symbol, type, side, amount, price);
    } catch (e) {
      logger.error('OwnerClient.createOrder:', e.message);
      return null;
    }
  }

  async testConnection() {
    try {
      await this.exchange.fetchBalance();
      logger.info('✅ Connexion Binance owner validée');
      return { success: true };
    } catch (e) {
      logger.error('OwnerClient.testConnection:', e.message);
      return { success: false, error: e.message };
    }
  }
}

// ─── API PUBLIQUE (sans authentification) ────────────────────
const publicExchange = new ccxt.binance({ enableRateLimit: true });

async function getPublicPrice(symbol) {
  try {
    const t = await publicExchange.fetchTicker(symbol);
    return t.last;
  } catch (e) {
    logger.error('getPublicPrice:', e.message);
    return null;
  }
}

async function getPublicOHLCV(symbol, timeframe = '1h', limit = 100) {
  try {
    return await publicExchange.fetchOHLCV(symbol, timeframe, undefined, limit);
  } catch (e) {
    logger.error('getPublicOHLCV:', e.message);
    return [];
  }
}

async function getPublicTicker(symbol) {
  try {
    return await publicExchange.fetchTicker(symbol);
  } catch (e) {
    logger.error('getPublicTicker:', e.message);
    return null;
  }
}

async function getPublic24hStats(symbol) {
  try {
    const t = await publicExchange.fetchTicker(symbol);
    return {
      symbol,
      price:         t.last,
      change:        t.change,
      changePercent: t.percentage,
      high:          t.high,
      low:           t.low,
      volume:        t.baseVolume,
      quoteVolume:   t.quoteVolume,
    };
  } catch (e) {
    logger.error('getPublic24hStats:', e.message);
    return null;
  }
}

async function getMarkets(quoteAsset = 'USDT', limit = 50) {
  try {
    await publicExchange.loadMarkets();
    const markets = Object.values(publicExchange.markets)
      .filter(m => m.active && m.quote === quoteAsset && m.spot)
      .slice(0, limit)
      .map(m => m.symbol);
    logger.info(`📊 ${markets.length} paires ${quoteAsset} chargées depuis Binance`);
    return markets;
  } catch (e) {
    logger.error('getMarkets:', e.message);
    logger.warn('⚠️ Fallback paires majeures');
    return MAJOR_PAIRS;
  }
}

async function getPublicOrderBook(symbol, depth = 5) {
  try {
    return await publicExchange.fetchOrderBook(symbol, depth);
  } catch (e) {
    logger.error('getPublicOrderBook:', e.message);
    return { bids: [], asks: [] };
  }
}

// ─── Singleton owner ──────────────────────────────────────────
let _ownerClient = null;

function getOwnerClient() {
  if (!_ownerClient) {
    try {
      _ownerClient = new OwnerBinanceClient();
    } catch (e) {
      logger.warn('getOwnerClient:', e.message);
      return null;
    }
  }
  return _ownerClient;
}

// ─── Factory depuis données user Firebase ────────────────────
function createUserClient(user) {
  if (!user?.binanceApiKey || !user?.binanceSecretKey) {
    throw new Error(`User ${user?.userId} : clés Binance non configurées`);
  }
  return new BinanceClient(user.binanceApiKey, user.binanceSecretKey);
}

// ─── Exports ──────────────────────────────────────────────────
module.exports = {
  BinanceClient,
  OwnerBinanceClient,
  getOwnerClient,
  createUserClient,
  getLivePrice,
  startPriceStream,
  getPublicPrice,
  getPublicOHLCV,
  getPublicTicker,
  getPublic24hStats,
  getPublicOrderBook,
  getMarkets,
  MAJOR_PAIRS,
};