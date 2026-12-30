'use strict';

/**
 * src/strategies/grid.js
 * Nahouri Bot v5.0 — Stratégie Grid Trading
 * Place des ordres buy/sell à intervalles réguliers autour du prix courant.
 * Cohérent avec dca.js : config DB, risk-manager, logs structurés.
 */

const logger      = require('../utils/logger');
const { db }      = require('../storage/database');          // ✅ FIX Bug 1
const riskManager = require('../core/risk-manager');

// ─────────────────────────────────────────────
// CONSTANTES PAR DÉFAUT
// ─────────────────────────────────────────────
const DEFAULT_SYMBOL      = 'BTC/USDT';
const DEFAULT_LEVELS      = 5;
const DEFAULT_SPREAD      = 0.01;       // 1% entre chaque niveau
const DEFAULT_CAPITAL_PCT = 0.20;       // 20% du solde USDT alloué à la grille
const MIN_ORDER_USDT      = 5;

// ─────────────────────────────────────────────
// UTILITAIRES INTERNES
// ─────────────────────────────────────────────

/**
 * Charge la config grid depuis la DB (tradingConfig) ou retourne les défauts.
 * @param {string} userId
 * @returns {Promise<object>}
 */
async function _loadGridConfig(userId) {
  try {
    const cfg = await db.getTradingConfig(userId);
    return {
      symbol:     cfg?.symbol      || DEFAULT_SYMBOL,
      levels:     cfg?.gridLevels  || DEFAULT_LEVELS,
      spread:     cfg?.gridSpread  || DEFAULT_SPREAD,
      capitalPct: cfg?.capitalPct  || DEFAULT_CAPITAL_PCT,
    };
  } catch (e) {
    logger.warn(`[GRID] Config DB indisponible pour ${userId}, utilisation des défauts`);
    return {
      symbol:     DEFAULT_SYMBOL,
      levels:     DEFAULT_LEVELS,
      spread:     DEFAULT_SPREAD,
      capitalPct: DEFAULT_CAPITAL_PCT,
    };
  }
}

/**
 * Sauvegarde l'état de la grille active en DB Firestore (pour cancel/reprise).
 * @param {string} userId
 * @param {Array}  orders
 * @param {object} meta
 */
async function _saveGridState(userId, orders, meta) {
  try {
    await db.setGridState(userId, {
      active:    true,
      orders,
      meta,
      updatedAt: new Date(),
    });
  } catch (e) {
    logger.warn(`[GRID] Impossible de sauvegarder l'état grille : ${e.message}`);
  }
}

/**
 * Calcule la taille en base-asset pour un ordre, à partir d'un budget USDT
 * et du prix réel de l'ordre (buyPrice ou sellPrice).
 * @param {number} budgetUsdt
 * @param {number} price
 * @returns {number}
 */
function _sizeFromUsdt(budgetUsdt, price) {
  if (!price || price <= 0 || !budgetUsdt || budgetUsdt <= 0) return 0;
  return parseFloat((budgetUsdt / price).toFixed(6));
}

// ─────────────────────────────────────────────
// FONCTION PRINCIPALE — runGrid
// ─────────────────────────────────────────────

/**
 * Lance la stratégie Grid pour un utilisateur.
 * @param {object} user          — document User Firestore        // ✅ FIX Bug 3
 * @param {object} binanceClient — instance BinanceClient (src/exchanges/binance.js)
 * @returns {Promise<Array>}     — liste des ordres passés
 */
async function runGrid(user, binanceClient) {
  const userId = user._id?.toString() || user.telegramId?.toString();
  logger.info(`[GRID] ▶ Démarrage grille — user=${userId}`);

  try {
    // ── 1. Charger la configuration ──────────────────────────────────────────
    const config = await _loadGridConfig(userId);
    const { symbol, levels, spread, capitalPct } = config;

    logger.trading(`[GRID] Config — symbol=${symbol} niveaux=${levels} spread=${(spread * 100).toFixed(1)}% capital=${(capitalPct * 100).toFixed(0)}%`);

    // ── 2. Kill switch global ─────────────────────────────────────────────────
    const killActive = await riskManager.checkKillSwitch(userId);
    if (killActive) {
      logger.warn(`[GRID] Kill switch actif — abandon`);
      return [];
    }

    // ── 3. Récupérer solde & prix ─────────────────────────────────────────────
    const balanceData = await binanceClient.getBalance();
    const usdtFree    = parseFloat(                               // ✅ FIX Bug 2
      balanceData?.USDT?.free ?? balanceData?.free?.USDT ?? 0
    );

    if (!usdtFree || isNaN(usdtFree) || usdtFree < MIN_ORDER_USDT * 2) {
      logger.warn(`[GRID] Solde USDT insuffisant : ${usdtFree}`);
      return [];
    }

    const currentPrice = await binanceClient.getPrice(symbol);
    if (!currentPrice || currentPrice <= 0 || isNaN(currentPrice)) {
      logger.error(`[GRID] Prix invalide pour ${symbol}`);
      return [];
    }

    logger.info(`[GRID] Prix courant ${symbol} = ${currentPrice} USDT | Solde libre = ${usdtFree} USDT`);

    // ── 4. Calcul du budget par niveau ────────────────────────────────────────
    const totalBudgetUsdt = parseFloat((usdtFree * capitalPct).toFixed(2));
    const halfLevels      = Math.floor(levels / 2);
    const budgetPerLevel  = parseFloat((totalBudgetUsdt / (halfLevels * 2)).toFixed(2));

    if (budgetPerLevel < MIN_ORDER_USDT) {
      logger.warn(`[GRID] Budget par niveau trop faible : ${budgetPerLevel} USDT (min ${MIN_ORDER_USDT})`);
      return [];
    }

    logger.info(`[GRID] Budget total = ${totalBudgetUsdt} USDT | Par niveau = ${budgetPerLevel} USDT | Niveaux chaque côté = ${halfLevels}`);

    // ── 5. Placement des ordres ───────────────────────────────────────────────
    const orders       = [];
    const failedLevels = [];

    for (let i = 1; i <= halfLevels; i++) {
      const buyPrice  = parseFloat((currentPrice * (1 - spread * i)).toFixed(4));
      const sellPrice = parseFloat((currentPrice * (1 + spread * i)).toFixed(4));

      // ✅ FIX Bug 4 — taille calculée sur le prix réel de chaque ordre
      const buySize  = _sizeFromUsdt(budgetPerLevel, buyPrice);
      const sellSize = _sizeFromUsdt(budgetPerLevel, sellPrice);

      // ── Validation Risk Manager ──
      const canBuy = await riskManager.canOpenTrade(userId, {
        side:   'buy',
        symbol,
        price:  buyPrice,
        size:   buySize,
        budget: budgetPerLevel,
      });

      const canSell = await riskManager.canOpenTrade(userId, {
        side:   'sell',
        symbol,
        price:  sellPrice,
        size:   sellSize,
        budget: budgetPerLevel,
      });

      // ── Ordre BUY ──
      if (canBuy) {
        try {
          const buyOrder = await binanceClient.createOrder(symbol, 'buy', buySize, buyPrice);
          if (buyOrder) {
            orders.push({
              ...buyOrder,
              strategy:    'GRID',
              side:        'buy',
              level:       i,
              targetPrice: buyPrice,
              sizeUsdt:    budgetPerLevel,
            });
            logger.trading(`[GRID] ✅ BUY  niveau ${i} | prix=${buyPrice} | taille=${buySize} | ${budgetPerLevel} USDT`);
          }
        } catch (e) {
          logger.error(`[GRID] ❌ BUY  niveau ${i} échoué : ${e.message}`);
          failedLevels.push({ level: i, side: 'buy', error: e.message });
        }
      } else {
        logger.warn(`[GRID] BUY  niveau ${i} refusé par risk-manager`);
        failedLevels.push({ level: i, side: 'buy', error: 'risk-manager refus' });
      }

      // ── Ordre SELL ──
      if (canSell) {
        try {
          const sellOrder = await binanceClient.createOrder(symbol, 'sell', sellSize, sellPrice);
          if (sellOrder) {
            orders.push({
              ...sellOrder,
              strategy:    'GRID',
              side:        'sell',
              level:       i,
              targetPrice: sellPrice,
              sizeUsdt:    budgetPerLevel,
            });
            logger.trading(`[GRID] ✅ SELL niveau ${i} | prix=${sellPrice} | taille=${sellSize} | ${budgetPerLevel} USDT`);
          }
        } catch (e) {
          logger.error(`[GRID] ❌ SELL niveau ${i} échoué : ${e.message}`);
          failedLevels.push({ level: i, side: 'sell', error: e.message });
        }
      } else {
        logger.warn(`[GRID] SELL niveau ${i} refusé par risk-manager`);
        failedLevels.push({ level: i, side: 'sell', error: 'risk-manager refus' });
      }
    }

    // ── 6. Sauvegarde état grille en DB Firestore ─────────────────────────────
    if (orders.length > 0) {
      await _saveGridState(userId, orders, {
        symbol,
        levels,
        spread,
        capitalPct,
        budgetTotal:    totalBudgetUsdt,
        budgetPerLevel,
        centerPrice:    currentPrice,
        startedAt:      new Date(),
        failed:         failedLevels,
      });
    }

    // ── 7. Résumé ─────────────────────────────────────────────────────────────
    const buyCount  = orders.filter(o => o.side === 'buy').length;
    const sellCount = orders.filter(o => o.side === 'sell').length;

    logger.info(
      `[GRID] ✅ Terminé — ${orders.length} ordres passés (${buyCount} BUY / ${sellCount} SELL) | ${failedLevels.length} échoués`
    );

    return orders;

  } catch (e) {
    logger.error(`[GRID] Erreur fatale : ${e.message}`);
    return [];
  }
}

// ─────────────────────────────────────────────
// ANNULATION DE GRILLE — cancelGrid
// ─────────────────────────────────────────────

/**
 * Annule tous les ordres ouverts d'une grille active et nettoie la DB Firestore.
 * @param {object} user          — document User Firestore
 * @param {object} binanceClient — instance BinanceClient
 * @returns {Promise<{ cancelled: number, failed: number }>}
 */
async function cancelGrid(user, binanceClient) {
  const userId = user._id?.toString() || user.telegramId?.toString();
  logger.info(`[GRID] 🛑 Annulation grille — user=${userId}`);

  let cancelled = 0;
  let failed    = 0;

  try {
    const state = await db.getGridState(userId);
    if (!state || !state.active || !Array.isArray(state.orders) || state.orders.length === 0) {
      logger.info(`[GRID] Aucune grille active à annuler`);
      return { cancelled: 0, failed: 0 };
    }

    for (const order of state.orders) {
      const orderId = order.id || order.orderId;
      const symbol  = order.symbol || state.meta?.symbol;
      if (!orderId || !symbol) continue;

      try {
        await binanceClient.cancelOrder(orderId, symbol);
        cancelled++;
        logger.trading(`[GRID] Ordre ${orderId} annulé`);
      } catch (e) {
        failed++;
        logger.warn(`[GRID] Impossible d'annuler ordre ${orderId} : ${e.message}`);
      }
    }

    await db.setGridState(userId, {
      active:    false,
      orders:    [],
      meta:      { ...state.meta, cancelledAt: new Date() },
      updatedAt: new Date(),
    });

    logger.info(`[GRID] Annulation terminée — ${cancelled} annulés / ${failed} échoués`);
    return { cancelled, failed };

  } catch (e) {
    logger.error(`[GRID] Erreur annulation : ${e.message}`);
    return { cancelled, failed };
  }
}

// ─────────────────────────────────────────────
// STATUT DE LA GRILLE — getGridStatus
// ─────────────────────────────────────────────

/**
 * Retourne l'état courant de la grille (depuis DB Firestore).
 * @param {string} userId
 * @returns {Promise<object|null>}
 */
async function getGridStatus(userId) {
  try {
    const state = await db.getGridState(userId);
    if (!state || !state.active) return null;

    const buyOrders  = (state.orders || []).filter(o => o.side === 'buy');
    const sellOrders = (state.orders || []).filter(o => o.side === 'sell');

    return {
      active:         true,
      symbol:         state.meta?.symbol,
      centerPrice:    state.meta?.centerPrice,
      levels:         state.meta?.levels,
      spread:         state.meta?.spread,
      budgetTotal:    state.meta?.budgetTotal,
      budgetPerLevel: state.meta?.budgetPerLevel,
      startedAt:      state.meta?.startedAt,
      ordersTotal:    state.orders.length,
      buyOrders:      buyOrders.length,
      sellOrders:     sellOrders.length,
    };
  } catch (e) {
    logger.error(`[GRID] getGridStatus erreur : ${e.message}`);
    return null;
  }
}

// ─────────────────────────────────────────────
module.exports = { runGrid, cancelGrid, getGridStatus };