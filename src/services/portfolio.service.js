'use strict';

// src/services/portfolio.service.js
// Nahouri Bot v6.0 — Calcul performances et portfolio utilisateur

const { getOpenTradesForUser, getAllClosedTrades, getUserStats } = require('../storage/database');
const { getMultiplePrices } = require('./market.service');
const { calcUnrealizedPnl } = require('./trade.service');
const logger = require('../utils/logger');

// ─── Portfolio complet avec PnL temps réel ────────────────────────────────────
async function getPortfolio(telegramId) {
  try {
    const openTrades = await getOpenTradesForUser(telegramId);

    if (!openTrades || openTrades.length === 0) {
      return {
        openTrades:      [],
        totalUnrealized: 0,
        totalInvested:   0,
        positionsCount:  0,
      };
    }

    // Récupérer les prix actuels de toutes les paires ouvertes
    const symbols       = [...new Set(openTrades.map(t => t.symbol))];
    const currentPrices = await getMultiplePrices(symbols);

    let totalUnrealized = 0;
    let totalInvested   = 0;

    const positions = openTrades.map(trade => {
      const priceData    = currentPrices[trade.symbol];
      const currentPrice = priceData ? priceData.price : trade.entryPrice;
      const pnl          = calcUnrealizedPnl(trade, currentPrice);

      totalUnrealized += pnl.pnlUsdt;
      totalInvested   += trade.amount || 0;

      return {
        id:           trade.id,
        symbol:       trade.symbol,
        side:         trade.side,
        strategy:     trade.strategy,
        entryPrice:   trade.entryPrice,
        currentPrice,
        amount:       trade.amount,
        pnlUsdt:      pnl.pnlUsdt,
        pnlPct:       pnl.pnlPct,
        openedAt:     trade.openedAt,
        stopLoss:     trade.stopLoss   || null,
        takeProfit:   trade.takeProfit || null,
      };
    });

    return {
      openTrades:      positions,
      totalUnrealized: parseFloat(totalUnrealized.toFixed(4)),
      totalInvested:   parseFloat(totalInvested.toFixed(2)),
      positionsCount:  positions.length,
    };
  } catch (err) {
    logger.error(`[portfolio.service] getPortfolio: ${err.message}`);
    return { openTrades: [], totalUnrealized: 0, totalInvested: 0, positionsCount: 0 };
  }
}

// ─── Statistiques globales de performance ─────────────────────────────────────
async function getPerformanceStats(telegramId) {
  try {
    const [stats, closedTrades] = await Promise.all([
      getUserStats(telegramId),
      getAllClosedTrades(telegramId),
    ]);

    if (!closedTrades || closedTrades.length === 0) {
      return {
        ...stats,
        bestTrade:       null,
        worstTrade:      null,
        avgPnl:          0,
        totalCommission: 0,
        sharpeRatio:     0,
      };
    }

    // Meilleur et pire trade
    let bestTrade  = closedTrades[0];
    let worstTrade = closedTrades[0];
    let totalComm  = 0;
    const pnls     = [];

    closedTrades.forEach(t => {
      const pnl = t.pnlUsdt || 0;
      pnls.push(pnl);
      totalComm += t.commission || 0;

      if (pnl > (bestTrade.pnlUsdt  || 0)) bestTrade  = t;
      if (pnl < (worstTrade.pnlUsdt || 0)) worstTrade = t;
    });

    // Moyenne PnL
    const avgPnl = pnls.reduce((a, b) => a + b, 0) / pnls.length;

    // Sharpe ratio simplifié
    const mean     = avgPnl;
    const variance = pnls.reduce((s, v) => s + Math.pow(v - mean, 2), 0) / pnls.length;
    const stdDev   = Math.sqrt(variance);
    const sharpe   = stdDev > 0 ? parseFloat((mean / stdDev).toFixed(2)) : 0;

    return {
      ...stats,
      bestTrade: {
        symbol:  bestTrade.symbol,
        pnlUsdt: bestTrade.pnlUsdt,
        pnlPct:  bestTrade.pnlPct,
        date:    bestTrade.closedAt,
      },
      worstTrade: {
        symbol:  worstTrade.symbol,
        pnlUsdt: worstTrade.pnlUsdt,
        pnlPct:  worstTrade.pnlPct,
        date:    worstTrade.closedAt,
      },
      avgPnl:          parseFloat(avgPnl.toFixed(4)),
      totalCommission: parseFloat(totalComm.toFixed(4)),
      sharpeRatio:     sharpe,
    };
  } catch (err) {
    logger.error(`[portfolio.service] getPerformanceStats: ${err.message}`);
    return null;
  }
}

// ─── Résumé rapide pour le dashboard ─────────────────────────────────────────
async function getQuickSummary(telegramId) {
  try {
    const [portfolio, stats] = await Promise.all([
      getPortfolio(telegramId),
      getUserStats(telegramId),
    ]);

    return {
      positionsOuvertes: portfolio.positionsCount,
      pnlNonRealise:     portfolio.totalUnrealized,
      capitalInvesti:    portfolio.totalInvested,
      gainMensuel:       stats?.monthlyGain    || 0,
      totalTrades:       stats?.totalTrades    || 0,
      tauxReussite:      stats?.winRate        || 0,
      commissionPayee:   stats?.commissionPaid || 0,
    };
  } catch (err) {
    logger.error(`[portfolio.service] getQuickSummary: ${err.message}`);
    return null;
  }
}

// ─── Calcul drawdown actuel ───────────────────────────────────────────────────
async function getCurrentDrawdown(telegramId) {
  try {
    const closedTrades = await getAllClosedTrades(telegramId);
    if (!closedTrades || closedTrades.length === 0) return 0;

    let peak        = 0;
    let cumulative  = 0;
    let maxDrawdown = 0;

    closedTrades.slice().reverse().forEach(t => {
      cumulative += t.pnlUsdt || 0;
      if (cumulative > peak) peak = cumulative;
      const dd = peak > 0 ? ((peak - cumulative) / peak) * 100 : 0;
      if (dd > maxDrawdown) maxDrawdown = dd;
    });

    return parseFloat(maxDrawdown.toFixed(2));
  } catch (err) {
    logger.error(`[portfolio.service] getCurrentDrawdown: ${err.message}`);
    return 0;
  }
}

module.exports = {
  getPortfolio,
  getPerformanceStats,
  getQuickSummary,
  getCurrentDrawdown,
};