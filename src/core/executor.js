'use strict';

/**
 * src/core/executor.js
 * Nahouri Bot v5.1 — Transforme un signal en ordre réel Binance
 *
 * v5.1 : alignement complet sur :
 *  - database.js  → getUser, saveTrade, closeTrade, getTrade, getOpenTradesForUser
 *  - binance.js   → createUserClient(user) + client.createOrder(symbol, side, amount, price)
 *  - engine.js    → interface executeForUser(user, signal, client) → tradeResult | null
 */

const { createUserClient, getLivePrice } = require('../exchanges/binance');
const {
  getUser,
  saveTrade,
  closeTrade,
  getTrade,
  getOpenTradesForUser,
  updateUser,
}                                         = require('../storage/database');
const logger                              = require('../utils/logger');

// ─── Import sécurisé commission ───────────────────────────────
let processTradeCommission;
try {
  ({ processTradeCommission } = require('../monetization/commission'));
} catch (_) {
  processTradeCommission = null;
}

// ─── Constantes ───────────────────────────────────────────────
const ORDER_TIMEOUT_MS   = 15000;  // 15s max
const SLIPPAGE_TOLERANCE = 0.005;  // 0.5%
const MIN_NOTIONAL_USDT  = 10;     // montant min Binance en USDT
const MAX_ORDER_RETRIES  = 3;

// ─── Helpers ──────────────────────────────────────────────────
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function roundStep(qty, stepSize) {
  if (!stepSize || stepSize === 0) return qty;
  const precision = Math.round(-Math.log10(stepSize));
  return parseFloat(qty.toFixed(precision));
}

// ─── validateSignal ───────────────────────────────────────────
/**
 * Valide un signal avant exécution.
 * @param {object} user
 * @param {object} signal { symbol, side, amount, ... }
 * @returns {{ valid: boolean, reason?: string, currentPrice?: number }}
 */
async function validateSignal(user, signal) {
  if (!signal || !signal.symbol || !signal.side || !signal.amount) {
    return { valid: false, reason: 'Signal incomplet : symbol / side / amount requis' };
  }

  const side = signal.side.toLowerCase();
  if (!['buy', 'sell'].includes(side)) {
    return { valid: false, reason: `Side invalide : ${signal.side}` };
  }

  if (!user.binanceApiKey || !user.binanceSecretKey) {
    return { valid: false, reason: 'Clés API Binance non configurées' };
  }

  if (typeof signal.amount !== 'number' || signal.amount <= 0) {
    return { valid: false, reason: `Montant invalide : ${signal.amount}` };
  }

  // Vérification prix et montant minimum
  let currentPrice;
  try {
    currentPrice = await getLivePrice(signal.symbol);
    if (!currentPrice) throw new Error('Prix null');
  } catch (e) {
    return { valid: false, reason: `Prix indisponible pour ${signal.symbol}` };
  }

  const notional = signal.amount * currentPrice;
  if (notional < MIN_NOTIONAL_USDT) {
    return {
      valid: false,
      reason: `Montant notionnel trop faible : ${notional.toFixed(2)} USDT (min ${MIN_NOTIONAL_USDT} USDT)`,
    };
  }

  // Pas de position déjà ouverte sur ce symbole
  try {
    const openTrades = await getOpenTradesForUser(user.telegramId);
    const duplicate  = openTrades.find(
      (t) => t.symbol === signal.symbol && t.side === side
    );
    if (duplicate) {
      return {
        valid: false,
        reason: `Position déjà ouverte sur ${signal.symbol} (${side})`,
      };
    }
  } catch (_) {}

  return { valid: true, currentPrice };
}

// ─── executeForUser ───────────────────────────────────────────
/**
 * Interface principale appelée par engine.js.
 * Reçoit user + signal + client déjà instancié.
 *
 * @param {object} user    — doc user Firestore
 * @param {object} signal  — { symbol, side, amount, price?, strategy?, stopLoss?, takeProfit? }
 * @param {object} client  — BinanceClient instancié par engine.js
 * @returns {Promise<object|null>} tradeResult { price, amount, pnl, side, symbol } ou null
 */
async function executeForUser(user, signal, client) {
  const userId = String(user.telegramId);

  try {
    // ── 1. Validation du signal ────────────────────────────────
    const validation = await validateSignal(user, signal);
    if (!validation.valid) {
      logger.warn(`[EXECUTOR] user=${userId} signal invalide : ${validation.reason}`);
      return null;
    }

    const currentPrice = validation.currentPrice;
    const side         = signal.side.toLowerCase();
    const symbol       = signal.symbol;
    const amount       = signal.amount;

    // ── 2. Calcul de la quantité en unité de base ──────────────
    // amount peut être en USDT (si < currentPrice) ou en unité base déjà
    let qty;
    if (amount < currentPrice) {
      // amount est en USDT → convertir en quantité
      qty = amount / currentPrice;
    } else {
      qty = amount;
    }
    qty = roundStep(qty, 0.00001);

    // ── 3. Exécution de l'ordre via BinanceClient ──────────────
    let binanceOrder = null;
    let lastError    = null;
    const limitPrice = signal.price || null;

    for (let attempt = 1; attempt <= MAX_ORDER_RETRIES; attempt++) {
      try {
        // createOrder(symbol, side, amount, price) — price=null → market
        binanceOrder = await Promise.race([
          client.createOrder(symbol, side, qty, limitPrice),
          sleep(ORDER_TIMEOUT_MS).then(() => {
            throw new Error('Timeout Binance (15s)');
          }),
        ]);
        if (binanceOrder) break;
      } catch (e) {
        lastError = e.message;
        logger.error(`[EXECUTOR] Tentative ${attempt}/${MAX_ORDER_RETRIES} user=${userId}: ${e.message}`);
        if (attempt < MAX_ORDER_RETRIES) await sleep(1500 * attempt);
      }
    }

    if (!binanceOrder) {
      logger.error(`[EXECUTOR] Ordre Binance échoué après ${MAX_ORDER_RETRIES} tentatives : ${lastError}`);
      return null;
    }

    // ── 4. Prix et quantité réels d'exécution ─────────────────
    const executedPrice = parseFloat(
      binanceOrder.average || binanceOrder.price || currentPrice
    );
    const executedQty = parseFloat(
      binanceOrder.filled  || binanceOrder.amount || qty
    );

    // ── 5. Sauvegarde du trade en Firestore ───────────────────
    const tradeData = {
      userId,
      symbol,
      side,
      strategy:       signal.strategy  || user.tradingStrategy || 'dca',
      amount:         executedQty,
      entryPrice:     executedPrice,
      notional:       executedQty * executedPrice,
      binanceOrderId: String(binanceOrder.id || ''),
      stopLoss:       signal.stopLoss   || user.stopLoss   || null,
      takeProfit:     signal.takeProfit || user.takeProfit || null,
      pnl:            0,
      commission:     0,
    };

    const savedTrade = await saveTrade(tradeData);
    const tradeId    = savedTrade?.id;

    logger.info(
      `[EXECUTOR] ✅ user=${userId} ${side} ${executedQty} ${symbol} ` +
      `@ ${executedPrice} USDT | tradeId=${tradeId || 'n/a'}`
    );

    // ── 6. Commission (non bloquant) ──────────────────────────
    if (processTradeCommission && tradeId) {
      processTradeCommission({
        userId,
        tradeId,
        symbol,
        side,
        amount:   executedQty,
        price:    executedPrice,
        notional: tradeData.notional,
        pnl:      0, // PnL calculé à la clôture
      }).catch((e) => logger.warn(`[EXECUTOR] Commission non traitée: ${e.message}`));
    }

    // ── 7. Retourne tradeResult à engine.js ───────────────────
    return {
      tradeId,
      symbol,
      side,
      price:    executedPrice,
      amount:   executedQty,
      notional: tradeData.notional,
      pnl:      0, // PnL = 0 à l'entrée, calculé à la sortie
      strategy: tradeData.strategy,
    };

  } catch (err) {
    logger.error(`[EXECUTOR] Erreur fatale user=${userId}: ${err.message}`);
    return null;
  }
}

// ─── closePosition ────────────────────────────────────────────
/**
 * Ferme une position ouverte (ordre inverse).
 * Appelé par risk-manager.js ou commandes /stop.
 *
 * @param {string} userId
 * @param {string} tradeId
 * @returns {Promise<{ success: boolean, pnl?: number, error?: string }>}
 */
async function closePosition(userId, tradeId) {
  try {
    // ── 1. Récupération trade ──────────────────────────────────
    const trade = await getTrade(tradeId);
    if (!trade)                  return { success: false, error: `Trade introuvable : ${tradeId}` };
    if (trade.userId !== userId) return { success: false, error: `Trade ${tradeId} n'appartient pas à ${userId}` };
    if (trade.status !== 'open') return { success: false, error: `Trade ${tradeId} déjà clôturé` };

    // ── 2. Récupération user + client ─────────────────────────
    const user = await getUser(userId);
    if (!user) return { success: false, error: `Utilisateur introuvable : ${userId}` };

    let client;
    try {
      client = createUserClient(user);
    } catch (e) {
      return { success: false, error: `Client Binance : ${e.message}` };
    }

    // ── 3. Ordre de clôture (côté inverse) ────────────────────
    const closeSide = trade.side === 'buy' ? 'sell' : 'buy';
    let closeOrder  = null;
    let lastError   = null;

    for (let attempt = 1; attempt <= MAX_ORDER_RETRIES; attempt++) {
      try {
        closeOrder = await Promise.race([
          client.createOrder(trade.symbol, closeSide, trade.amount, null),
          sleep(ORDER_TIMEOUT_MS).then(() => {
            throw new Error('Timeout clôture (15s)');
          }),
        ]);
        if (closeOrder) break;
      } catch (e) {
        lastError = e.message;
        if (attempt < MAX_ORDER_RETRIES) await sleep(1500 * attempt);
      }
    }

    if (!closeOrder) {
      return { success: false, error: `Clôture Binance échouée : ${lastError}` };
    }

    // ── 4. Calcul PnL ─────────────────────────────────────────
    const exitPrice = parseFloat(closeOrder.average || closeOrder.price || 0);
    const pnl = trade.side === 'buy'
      ? (exitPrice - trade.entryPrice) * trade.amount
      : (trade.entryPrice - exitPrice) * trade.amount;

    // ── 5. Mise à jour Firestore ───────────────────────────────
    await closeTrade(userId, tradeId, {
      exitPrice,
      pnl:       parseFloat(pnl.toFixed(4)),
      pnlUsdt:   parseFloat(pnl.toFixed(4)),
    });

    // ── 6. Stats user ─────────────────────────────────────────
    const user2 = await getUser(userId); // re-fetch après closeTrade
    if (pnl >= 0) {
      await updateUser(userId, {
        totalProfit:  (user2?.totalProfit  || 0) + pnl,
        winningTrades: (user2?.winningTrades || 0) + 1,
        totalTrades:  (user2?.totalTrades  || 0) + 1,
      }).catch(() => {});
    } else {
      await updateUser(userId, {
        totalLoss:    (user2?.totalLoss    || 0) + Math.abs(pnl),
        losingTrades: (user2?.losingTrades || 0) + 1,
        totalTrades:  (user2?.totalTrades  || 0) + 1,
      }).catch(() => {});
    }

    logger.info(`[EXECUTOR] ✅ Position fermée tradeId=${tradeId} PnL=${pnl.toFixed(4)} USDT`);
    return { success: true, pnl: parseFloat(pnl.toFixed(4)), exitPrice };

  } catch (err) {
    logger.error(`[EXECUTOR] closePosition erreur: ${err.message}`);
    return { success: false, error: err.message };
  }
}

// ─── Exports ──────────────────────────────────────────────────
module.exports = {
  executeForUser,   // appelé par engine.js
  closePosition,    // appelé par risk-manager.js et commandes /stop
  validateSignal,
};