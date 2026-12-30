'use strict';

// src/services/risk.service.js
// Nahouri Bot v5.1 — Gestion du risque par utilisateur

const { getUser, updateUser } = require('../storage/database');
const { getCurrentDrawdown }  = require('./portfolio.service');
const { RISK }                = require('../config/constants');
const logger                  = require('../utils/logger');

// ─── Vérifier si le kill switch doit se déclencher ───────────────────────────
async function checkKillSwitch(telegramId) {
  try {
    const drawdown = await getCurrentDrawdown(telegramId);

    if (drawdown >= RISK.MAX_DRAWDOWN_PCT) {
      await triggerKillSwitch(telegramId, drawdown);
      return { triggered: true, drawdown };
    }

    return { triggered: false, drawdown };
  } catch (err) {
    logger.error(`[risk.service] checkKillSwitch ${telegramId}: ${err.message}`);
    return { triggered: false, drawdown: 0 };
  }
}

// ─── Déclencher le kill switch ────────────────────────────────────────────────
async function triggerKillSwitch(telegramId, drawdown) {
  try {
    await updateUser(telegramId, {
      tradingEnabled:  false,
      killSwitchAt:    Date.now(),
      killSwitchReason:`Drawdown ${drawdown.toFixed(2)}% >= ${RISK.MAX_DRAWDOWN_PCT}%`,
    });
    logger.warn(`[risk.service] 🛡️ Kill switch déclenché pour ${telegramId} — drawdown ${drawdown.toFixed(2)}%`);
    return true;
  } catch (err) {
    logger.error(`[risk.service] triggerKillSwitch ${telegramId}: ${err.message}`);
    return false;
  }
}

// ─── Valider un trade avant exécution ────────────────────────────────────────
async function validateTrade(telegramId, tradeData) {
  try {
    const user = await getUser(telegramId);
    if (!user) return { valid: false, reason: 'Utilisateur introuvable' };

    // Trading désactivé
    if (!user.tradingEnabled) {
      return { valid: false, reason: 'Trading désactivé sur votre compte' };
    }

    // Utilisateur bloqué
    if (user.isBlocked) {
      return { valid: false, reason: 'Compte bloqué' };
    }

    // Montant minimum
    if (tradeData.amount < RISK.TRADE_AMOUNT_MIN) {
      return {
        valid:  false,
        reason: `Montant minimum : ${RISK.TRADE_AMOUNT_MIN} USDT`,
      };
    }

    // Montant maximum
    if (tradeData.amount > RISK.TRADE_AMOUNT_MAX) {
      return {
        valid:  false,
        reason: `Montant maximum : ${RISK.TRADE_AMOUNT_MAX} USDT`,
      };
    }

    // Vérifier drawdown actuel
    const drawdown = await getCurrentDrawdown(telegramId);
    if (drawdown >= RISK.MAX_DRAWDOWN_PCT) {
      await triggerKillSwitch(telegramId, drawdown);
      return {
        valid:  false,
        reason: `Kill switch actif — drawdown ${drawdown.toFixed(2)}%`,
      };
    }

    return { valid: true, drawdown };
  } catch (err) {
    logger.error(`[risk.service] validateTrade ${telegramId}: ${err.message}`);
    return { valid: false, reason: 'Erreur validation risque' };
  }
}

// ─── Calculer stop loss automatique ──────────────────────────────────────────
function calcStopLoss(entryPrice, stopLossPct) {
  const pct = stopLossPct || RISK.STOP_LOSS_DEFAULT;
  return parseFloat((entryPrice * (1 - pct / 100)).toFixed(4));
}

// ─── Calculer take profit automatique ────────────────────────────────────────
function calcTakeProfit(entryPrice, takeProfitPct) {
  const pct = takeProfitPct || RISK.TAKE_PROFIT_DEFAULT;
  return parseFloat((entryPrice * (1 + pct / 100)).toFixed(4));
}

// ─── Calculer la taille de position selon le risque ──────────────────────────
function calcPositionSize(capital, riskPct, entryPrice, stopLossPrice) {
  try {
    const riskAmount  = capital * (riskPct / 100);
    const priceDiff   = Math.abs(entryPrice - stopLossPrice);
    if (priceDiff === 0) return 0;
    const size = riskAmount / priceDiff;
    return parseFloat(size.toFixed(6));
  } catch (err) {
    logger.error(`[risk.service] calcPositionSize: ${err.message}`);
    return 0;
  }
}

// ─── Récupérer les paramètres de risque d'un utilisateur ─────────────────────
async function getUserRiskParams(telegramId) {
  try {
    const user = await getUser(telegramId);
    if (!user) return null;

    return {
      stopLoss:    user.stopLoss    || RISK.STOP_LOSS_DEFAULT,
      takeProfit:  user.takeProfit  || RISK.TAKE_PROFIT_DEFAULT,
      tradeAmount: user.tradeAmount || RISK.TRADE_AMOUNT_MIN,
      maxTrades:   RISK.MAX_OPEN_TRADES,
      maxDrawdown: RISK.MAX_DRAWDOWN_PCT,
    };
  } catch (err) {
    logger.error(`[risk.service] getUserRiskParams ${telegramId}: ${err.message}`);
    return null;
  }
}

// ─── Réinitialiser le kill switch (admin ou utilisateur) ─────────────────────
async function resetKillSwitch(telegramId) {
  try {
    await updateUser(telegramId, {
      tradingEnabled:  true,
      killSwitchAt:    null,
      killSwitchReason:null,
    });
    logger.info(`[risk.service] Kill switch réinitialisé pour ${telegramId}`);
    return true;
  } catch (err) {
    logger.error(`[risk.service] resetKillSwitch ${telegramId}: ${err.message}`);
    return false;
  }
}

module.exports = {
  checkKillSwitch,
  triggerKillSwitch,
  validateTrade,
  calcStopLoss,
  calcTakeProfit,
  calcPositionSize,
  getUserRiskParams,
  resetKillSwitch,
};