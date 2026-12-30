'use strict';

/**
 * src/strategies/dca.strategy.js
 * Nahouri Bot v6.0 — Stratégie DCA (Dollar Cost Averaging)
 *
 * Principe :
 * - Achat régulier toutes les 4h peu importe le prix
 * - Lisse le prix moyen d'entrée sur le long terme
 * - Stop Loss global + Take Profit sur chaque position
 * - Idéal pour BTC/ETH sur le long terme
 */

const logger = require('../utils/logger');
const { db } = require('../storage/database');
const { openTrade } = require('../services/trade.service');

const DCA_INTERVAL_HOURS = 4; // Achat toutes les 4h

// ─── Exécuter une itération DCA ───────────────────────────────────────────────
async function runDCA(client, user, amount) {
  const { telegramId, activeSymbol, stopLoss, takeProfit, lastDCAAt } = user;
  const symbol = activeSymbol || 'BTC/USDT';

  try {
    // Vérifier si un achat est nécessaire
    if (!_isDCADue(lastDCAAt)) {
      logger.debug(`[DCA] User=${telegramId} | Prochain achat dans ${_nextDCAIn(lastDCAAt)} min`);
      return { action: 'wait', reason: 'interval_not_reached' };
    }

    // Récupérer le prix actuel
    const price = await client.getPrice(symbol);
    if (!price || price <= 0) {
      logger.warn(`[DCA] Prix indisponible pour ${symbol}`);
      return { action: 'skip', reason: 'price_unavailable' };
    }

    // Vérifier le solde disponible
    const balance = await client.getBalance();
    const available = balance?.free || 0;
    if (available < amount * 0.5) {
      logger.warn(`[DCA] User=${telegramId} | Solde insuffisant : ${available.toFixed(2)} USDT`);
      return { action: 'skip', reason: 'insufficient_balance', available };
    }

    const actualAmount = Math.min(amount, available * 0.95);
    const qty = parseFloat((actualAmount / price).toFixed(8));

    if (qty <= 0) return { action: 'skip', reason: 'qty_too_small' };

    // Passer l'ordre d'achat market
    logger.info(`[DCA] Achat | User=${telegramId} | ${qty} ${symbol} @ ${price} USDT`);
    const order = await client.createOrder(symbol, 'buy', qty);

    if (!order) {
      logger.error(`[DCA] Ordre échoué | User=${telegramId}`);
      return { action: 'error', reason: 'order_failed' };
    }

    // Calculer SL et TP
    const slPct = stopLoss  || 15;
    const tpPct = takeProfit || 30;
    const sl    = parseFloat((price * (1 - slPct / 100)).toFixed(8));
    const tp    = parseFloat((price * (1 + tpPct / 100)).toFixed(8));

    // Enregistrer dans Firebase
    const trade = await openTrade(telegramId, {
      symbol, side: 'buy', strategy: 'dca',
      amount: actualAmount, entryPrice: price,
      stopLoss: sl, takeProfit: tp,
      orderId: order.id,
    });

    // Mettre à jour lastDCAAt et les statistiques
    await db.collection('users').doc(String(telegramId)).update({
      lastDCAAt:    new Date().toISOString(),
      dcaTotalBuys: (user.dcaTotalBuys || 0) + 1,
      updatedAt:    Date.now(),
    });

    logger.info(`[DCA] ✅ Trade ouvert ${trade?.id} | ${qty} ${symbol} @ ${price} | SL:${sl} TP:${tp}`);

    return {
      action:      'bought',
      tradeId:     trade?.id,
      symbol,
      qty,
      price,
      amount:      actualAmount,
      sl,
      tp,
      orderId:     order.id,
    };

  } catch (err) {
    logger.error(`[DCA] runDCA User=${telegramId}: ${err.message}`);
    return { action: 'error', reason: err.message };
  }
}

// ─── Vérifier si un achat DCA est dû ─────────────────────────────────────────
function _isDCADue(lastDCAAt) {
  if (!lastDCAAt) return true;
  const last     = new Date(lastDCAAt);
  const interval = DCA_INTERVAL_HOURS * 60 * 60 * 1000;
  return Date.now() - last.getTime() >= interval;
}

// ─── Minutes avant le prochain DCA ───────────────────────────────────────────
function _nextDCAIn(lastDCAAt) {
  if (!lastDCAAt) return 0;
  const last     = new Date(lastDCAAt);
  const interval = DCA_INTERVAL_HOURS * 60 * 60 * 1000;
  const remaining = interval - (Date.now() - last.getTime());
  return Math.max(0, Math.round(remaining / 60000));
}

// ─── Statistiques DCA d'un utilisateur ───────────────────────────────────────
async function getDCAStats(telegramId) {
  try {
    const snap = await db.collection('trades')
      .where('userId', '==', String(telegramId))
      .where('strategy', '==', 'dca')
      .get();

    if (snap.empty) return { totalBuys: 0, avgEntryPrice: 0, totalInvested: 0 };

    const trades = snap.docs.map(d => d.data());
    const openTrades = trades.filter(t => t.status === 'open');

    const totalInvested = openTrades.reduce((a, t) => a + (t.amount || 0), 0);
    const avgEntry = openTrades.length > 0
      ? openTrades.reduce((a, t) => a + t.entryPrice, 0) / openTrades.length
      : 0;

    return {
      totalBuys:     trades.length,
      openPositions: openTrades.length,
      avgEntryPrice: parseFloat(avgEntry.toFixed(6)),
      totalInvested: parseFloat(totalInvested.toFixed(2)),
    };
  } catch (err) {
    logger.error(`[DCA] getDCAStats: ${err.message}`);
    return { totalBuys: 0, avgEntryPrice: 0, totalInvested: 0 };
  }
}

module.exports = { runDCA, getDCAStats };