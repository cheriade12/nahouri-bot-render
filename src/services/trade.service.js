'use strict';

// src/services/trade.service.js
// Nahouri Bot v6.0 — Gestion trades Firebase
// PATCH v6.0.5 : enregistrement solde initial + intégration moteur trading réel

const admin = require('firebase-admin');
const {
  saveTrade,
  closeTrade,
  getTrade,
  getOpenTrades,
  getOpenTradesForUser,
  getTradeHistory,
  getAllClosedTrades,
  updateTradeCommission,
  updateUser,
} = require('../storage/database');
const { getCommissionRate } = require('./user.service');
const logger = require('../utils/logger');

// ─── Ouvrir un trade ──────────────────────────────────────────────────────────
async function openTrade(telegramId, tradeData) {
  try {
    const trade = await saveTrade({
      userId:     String(telegramId),
      symbol:     tradeData.symbol,
      side:       tradeData.side       || 'buy',
      strategy:   tradeData.strategy   || 'dca',
      amount:     tradeData.amount     || 0,
      entryPrice: tradeData.entryPrice || 0,
      stopLoss:   tradeData.stopLoss   || null,
      takeProfit: tradeData.takeProfit || null,
      orderId:    tradeData.orderId    || null,
    });
    if (!trade) throw new Error('Impossible de sauvegarder le trade');
    logger.info(`[trade.service] Trade ouvert : ${trade.id} — ${tradeData.symbol} pour ${telegramId}`);
    return trade;
  } catch (err) {
    logger.error(`[trade.service] openTrade: ${err.message}`);
    return null;
  }
}

// ─── Fermer un trade + calcul PnL + commission ────────────────────────────────
async function closeTradeFull(telegramId, tradeId, closePrice, plan = 'gratuit') {
  try {
    const trade = await getTrade(tradeId);
    if (!trade) throw new Error(`Trade introuvable : ${tradeId}`);

    const pnlUsdt    = (closePrice - trade.entryPrice) * trade.amount;
    const pnlPct     = ((closePrice - trade.entryPrice) / trade.entryPrice) * 100;
    const commRate   = getCommissionRate(plan);
    const commission = pnlUsdt > 0 ? parseFloat((pnlUsdt * commRate).toFixed(4)) : 0;
    const netPnl     = pnlUsdt - commission;

    await closeTrade(telegramId, tradeId, {
      closePrice,
      pnlUsdt:    parseFloat(pnlUsdt.toFixed(4)),
      pnlPct:     parseFloat(pnlPct.toFixed(2)),
      commission,
      netPnl:     parseFloat(netPnl.toFixed(4)),
    });

    const isWin = pnlUsdt > 0;
    const inc   = admin.firestore.FieldValue.increment;

    await updateUser(telegramId, {
      totalTrades:    inc(1),
      winningTrades:  inc(isWin  ? 1 : 0),
      losingTrades:   inc(!isWin ? 1 : 0),
      totalProfit:    inc(isWin  ? pnlUsdt : 0),
      totalLoss:      inc(!isWin ? Math.abs(pnlUsdt) : 0),
      commissionPaid: inc(commission),
    });

    logger.info(`[trade.service] Trade fermé : ${tradeId} — PnL ${pnlUsdt.toFixed(2)} USDT — Commission ${commission.toFixed(4)} USDT`);

    return {
      tradeId, symbol: trade.symbol,
      entryPrice: trade.entryPrice, closePrice,
      pnlUsdt: parseFloat(pnlUsdt.toFixed(4)),
      pnlPct:  parseFloat(pnlPct.toFixed(2)),
      commission, netPnl: parseFloat(netPnl.toFixed(4)), isWin,
    };
  } catch (err) {
    logger.error(`[trade.service] closeTradeFull: ${err.message}`);
    return null;
  }
}

// ─── Démarrer le trading ──────────────────────────────────────────────────────
async function startTrading(telegramId, config) {
  try {
    const updates = {
      tradingActive:    true,
      activeStrategy:   config.strategy || 'dca',
      activeSymbol:     config.symbol   || 'BTC/USDT',
      activeAmount:     config.amount   || 0,
      tradingStartedAt: new Date().toISOString(),
    };

    // Enregistrer le solde initial pour le kill switch
    try {
      const { db } = require('../storage/database');
      const userDoc = await db.collection('users').doc(String(telegramId)).get();
      const user    = userDoc.data();
      if (user?.binanceApiKey && !user?.initialBalance) {
        const { createUserClient } = require('../exchanges/binance');
        const client  = createUserClient(user);
        const balance = await client.getBalance();
        if (balance?.free > 0) {
          updates.initialBalance = parseFloat((balance.free || 0).toFixed(2));
          logger.info(`[trade.service] Solde initial enregistré : ${updates.initialBalance} USDT | User=${telegramId}`);
        }
      }
    } catch (_) {}

    await updateUser(telegramId, updates);
    logger.info(`[trade.service] Trading démarré pour ${telegramId} — ${config.strategy} sur ${config.symbol}`);
    return true;
  } catch (err) {
    logger.error(`[trade.service] startTrading: ${err.message}`);
    return false;
  }
}

// ─── Arrêter le trading ───────────────────────────────────────────────────────
async function stopTrading(telegramId) {
  try {
    await updateUser(telegramId, {
      tradingActive:    false,
      activeStrategy:   null,
      activeSymbol:     null,
      activeAmount:     null,
      tradingStoppedAt: new Date().toISOString(),
    });
    logger.info(`[trade.service] Trading arrêté pour ${telegramId}`);
    return true;
  } catch (err) {
    logger.error(`[trade.service] stopTrading: ${err.message}`);
    return false;
  }
}

// ─── Récupérer les trades récents ─────────────────────────────────────────────
async function getRecentTrades(telegramId, limit = 10) {
  try { return await getTradeHistory(telegramId, limit); }
  catch (err) { logger.error(`[trade.service] getRecentTrades: ${err.message}`); return []; }
}

async function fetchOpenTrades(telegramId) {
  try { return await getOpenTradesForUser(telegramId); }
  catch (err) { logger.error(`[trade.service] fetchOpenTrades: ${err.message}`); return []; }
}

async function fetchTradeHistory(telegramId, limit = 10) {
  try { return await getTradeHistory(telegramId, limit); }
  catch (err) { logger.error(`[trade.service] fetchTradeHistory: ${err.message}`); return []; }
}

async function fetchAllClosedTrades(telegramId) {
  try { return await getAllClosedTrades(telegramId); }
  catch (err) { logger.error(`[trade.service] fetchAllClosedTrades: ${err.message}`); return []; }
}

function calcUnrealizedPnl(trade, currentPrice) {
  if (!trade || !currentPrice) return { pnlUsdt: 0, pnlPct: 0 };
  const pnl    = (currentPrice - trade.entryPrice) * trade.amount;
  const pnlPct = ((currentPrice - trade.entryPrice) / trade.entryPrice) * 100;
  return { pnlUsdt: parseFloat(pnl.toFixed(4)), pnlPct: parseFloat(pnlPct.toFixed(2)) };
}

function isStopLossTriggered(trade, currentPrice) {
  if (!trade.stopLoss) return false;
  return currentPrice <= trade.stopLoss;
}

function isTakeProfitTriggered(trade, currentPrice) {
  if (!trade.takeProfit) return false;
  return currentPrice >= trade.takeProfit;
}

module.exports = {
  openTrade, closeTradeFull, startTrading, stopTrading,
  getRecentTrades, fetchOpenTrades, fetchTradeHistory, fetchAllClosedTrades,
  calcUnrealizedPnl, isStopLossTriggered, isTakeProfitTriggered,
};