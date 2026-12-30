'use strict';

// src/services/commission.service.js
// Nahouri Bot v6.0 — Gestion commissions sur gains uniquement

const database            = require('../storage/database');
const { COMMISSION_RATES } = require('../config/constants');
const notificationService = require('./notification.service');
const logger              = require('../utils/logger');

// ─── db : support export { db } ET export direct ──────────────────────────────
// database.js peut exporter soit { db, getUser, ... } soit db directement
const db = database.db || database;

// ─────────────────────────────────────────────
//  CONSTANTES INTERNES
// ─────────────────────────────────────────────
const COLLECTIONS = {
  COMMISSIONS:        'commissions',
  USERS:              'users',
  TRADES:             'trades',
  COMMISSION_SUMMARY: 'commission_summary',
};

// ─────────────────────────────────────────────
//  1. CALCULER LA COMMISSION D'UN TRADE
// ─────────────────────────────────────────────
function calculateCommission(netProfit, plan = 'gratuit') {
  if (netProfit <= 0) {
    return { commissionAmount: 0, rate: 0, netAfterCommission: netProfit };
  }

  const rates = {
    gratuit:     0.07,
    standard:    0.04,
    vip:         0.01,
    haute_gamme: 0.00,
  };
  const rate             = rates[plan] ?? 0.07;
  const commissionAmount = parseFloat((netProfit * rate).toFixed(8));
  const netAfterCommission = parseFloat((netProfit - commissionAmount).toFixed(8));

  logger.debug(`[Commission] Plan=${plan} | Profit=${netProfit} | Rate=${rate * 100}% | Commission=${commissionAmount}`);

  return { commissionAmount, rate, netAfterCommission };
}

// ─────────────────────────────────────────────
//  2. ENREGISTRER UNE COMMISSION (AUDIT TRAIL)
// ─────────────────────────────────────────────
async function recordCommission(telegramId, tradeId, netProfit, plan, symbol, strategy) {
  try {
    const { commissionAmount, rate, netAfterCommission } = calculateCommission(netProfit, plan);

    if (commissionAmount <= 0) {
      logger.info(`[Commission] Aucune commission (plan=${plan}, profit=${netProfit})`);
      return null;
    }

    const timestamp = new Date().toISOString();
    const doc = {
      telegramId: String(telegramId),
      tradeId,
      symbol,
      strategy,
      plan,
      rate,
      netProfit:          parseFloat(netProfit.toFixed(8)),
      commissionAmount,
      netAfterCommission,
      status:    'pending',
      createdAt: timestamp,
      updatedAt: timestamp,
    };

    const docRef = await db.collection(COLLECTIONS.COMMISSIONS).add(doc);
    logger.info(`[Commission] Enregistrée | ID=${docRef.id} | User=${telegramId} | Montant=${commissionAmount} USDT`);
    return docRef.id;
  } catch (err) {
    logger.error(`[Commission] recordCommission: ${err.message}`);
    throw err;
  }
}

// ─────────────────────────────────────────────
//  3. MARQUER COMME TRANSFÉRÉE
// ─────────────────────────────────────────────
async function markCommissionTransferred(commissionId, txHash = null) {
  try {
    const data = { status: 'transferred', updatedAt: new Date().toISOString() };
    if (txHash) data.txHash = txHash;
    await db.collection(COLLECTIONS.COMMISSIONS).doc(commissionId).update(data);
    logger.info(`[Commission] Transférée | ID=${commissionId}`);
  } catch (err) {
    logger.error(`[Commission] markCommissionTransferred: ${err.message}`);
    throw err;
  }
}

// ─────────────────────────────────────────────
//  4. PIPELINE COMPLET APRÈS TRADE GAGNANT
// ─────────────────────────────────────────────
async function processTradeCommission(telegramId, tradeResult) {
  const { tradeId, symbol, strategy, netProfit } = tradeResult;

  try {
    // Récupérer le plan actuel
    const userSnap = await db.collection(COLLECTIONS.USERS).doc(String(telegramId)).get();
    if (!userSnap.exists) throw new Error(`Utilisateur introuvable : ${telegramId}`);
    const { plan = 'gratuit' } = userSnap.data();

    const { commissionAmount, rate, netAfterCommission } = calculateCommission(netProfit, plan);

    if (commissionAmount <= 0) {
      logger.info(`[Commission] Aucune commission — plan=${plan} (user=${telegramId})`);
      return { commissionId: null, commissionAmount: 0, netAfterCommission: netProfit };
    }

    const commissionId = await recordCommission(telegramId, tradeId, netProfit, plan, symbol, strategy);
    await updateUserCommissionSummary(telegramId, commissionAmount);

    try {
      await notificationService.sendCommissionNotification(telegramId, {
        symbol, strategy, netProfit, commissionAmount, netAfterCommission,
        rate: rate * 100, plan,
      });
    } catch (notifErr) {
      logger.warn(`[Commission] Notification échouée (non bloquant) : ${notifErr.message}`);
    }

    logger.info(`[Commission] Pipeline complet | User=${telegramId} | Commission=${commissionAmount} USDT`);
    return { commissionId, commissionAmount, netAfterCommission };
  } catch (err) {
    logger.error(`[Commission] processTradeCommission: ${err.message}`);
    throw err;
  }
}

// ─────────────────────────────────────────────
//  5. RÉSUMÉ MENSUEL PAR UTILISATEUR
// ─────────────────────────────────────────────
async function updateUserCommissionSummary(telegramId, amount) {
  try {
    const now      = new Date();
    const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const docId    = `${telegramId}_${monthKey}`;
    const ref      = db.collection(COLLECTIONS.COMMISSION_SUMMARY).doc(docId);
    const snap     = await ref.get();

    if (snap.exists) {
      const prev = snap.data();
      await ref.update({
        totalCommission: parseFloat(((prev.totalCommission || 0) + amount).toFixed(8)),
        tradeCount:      (prev.tradeCount || 0) + 1,
        updatedAt:       new Date().toISOString(),
      });
    } else {
      await ref.set({
        telegramId:     String(telegramId),
        month:          monthKey,
        totalCommission: parseFloat(amount.toFixed(8)),
        tradeCount:     1,
        createdAt:      new Date().toISOString(),
        updatedAt:      new Date().toISOString(),
      });
    }
  } catch (err) {
    logger.error(`[Commission] updateUserCommissionSummary: ${err.message}`);
  }
}

// ─────────────────────────────────────────────
//  6. RÉSUMÉ GLOBAL OWNER (ADMIN)
// ─────────────────────────────────────────────
async function getOwnerCommissionSummary(month = null) {
  try {
    const now          = new Date();
    const targetMonth  = month || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const snap         = await db.collection(COLLECTIONS.COMMISSION_SUMMARY).where('month', '==', targetMonth).get();

    let totalCommission = 0;
    let totalTrades     = 0;
    let userCount       = 0;

    snap.forEach(doc => {
      const d = doc.data();
      totalCommission += d.totalCommission || 0;
      totalTrades     += d.tradeCount      || 0;
      userCount++;
    });

    return {
      month:          targetMonth,
      totalCommission: parseFloat(totalCommission.toFixed(8)),
      totalTrades,
      userCount,
      averagePerUser: userCount > 0 ? parseFloat((totalCommission / userCount).toFixed(8)) : 0,
    };
  } catch (err) {
    logger.error(`[Commission] getOwnerCommissionSummary: ${err.message}`);
    throw err;
  }
}

// ─────────────────────────────────────────────
//  7. HISTORIQUE DES COMMISSIONS D'UN UTILISATEUR
// ─────────────────────────────────────────────
async function getUserCommissionHistory(telegramId, limit = 10) {
  try {
    const snap = await db
      .collection(COLLECTIONS.COMMISSIONS)
      .where('telegramId', '==', String(telegramId))
      .orderBy('createdAt', 'desc')
      .limit(limit)
      .get();

    const history = [];
    snap.forEach(doc => history.push({ id: doc.id, ...doc.data() }));
    return history;
  } catch (err) {
    logger.error(`[Commission] getUserCommissionHistory: ${err.message}`);
    return [];
  }
}

// ─────────────────────────────────────────────
//  8. COMMISSIONS EN ATTENTE (PENDING)
// ─────────────────────────────────────────────
async function getPendingCommissions() {
  try {
    const snap = await db
      .collection(COLLECTIONS.COMMISSIONS)
      .where('status', '==', 'pending')
      .orderBy('createdAt', 'asc')
      .get();

    const pending = [];
    snap.forEach(doc => pending.push({ id: doc.id, ...doc.data() }));
    logger.info(`[Commission] ${pending.length} commission(s) en attente`);
    return pending;
  } catch (err) {
    logger.error(`[Commission] getPendingCommissions: ${err.message}`);
    return [];
  }
}

// ─────────────────────────────────────────────
//  9. VÉRIFIER SI LE PLAN EST RENTABLE
// ─────────────────────────────────────────────
async function checkPlanOptimality(telegramId) {
  try {
    const now      = new Date();
    const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const docId    = `${telegramId}_${monthKey}`;

    const [snap, userSnap] = await Promise.all([
      db.collection(COLLECTIONS.COMMISSION_SUMMARY).doc(docId).get(),
      db.collection(COLLECTIONS.USERS).doc(String(telegramId)).get(),
    ]);

    if (!snap.exists || !userSnap.exists) {
      return { currentPlan: 'gratuit', recommendation: 'gratuit', reason: 'Données insuffisantes', estimatedMonthlyProfit: 0 };
    }

    const { totalCommission }    = snap.data();
    const { plan: currentPlan = 'gratuit' } = userSnap.data();

    const rates = { gratuit: 0.07, standard: 0.04, vip: 0.01, haute_gamme: 0.00 };
    const estimatedMonthlyProfit = totalCommission / (rates[currentPlan] || 0.07);

    let recommendation = 'gratuit';
    let reason         = '';

    if (estimatedMonthlyProfit >= 1120) {
      recommendation = 'vip';
      reason = `Gains estimés ~${estimatedMonthlyProfit.toFixed(0)} USD/mois — plan VIP économique`;
    } else if (estimatedMonthlyProfit >= 120) {
      recommendation = 'standard';
      reason = `Gains estimés ~${estimatedMonthlyProfit.toFixed(0)} USD/mois — plan Standard économique`;
    } else {
      reason = `Gains estimés ~${estimatedMonthlyProfit.toFixed(0)} USD/mois — plan Gratuit optimal`;
    }

    return {
      currentPlan,
      recommendation,
      estimatedMonthlyProfit: parseFloat(estimatedMonthlyProfit.toFixed(2)),
      reason,
    };
  } catch (err) {
    logger.error(`[Commission] checkPlanOptimality: ${err.message}`);
    return { currentPlan: 'gratuit', recommendation: 'gratuit', reason: 'Erreur analyse', estimatedMonthlyProfit: 0 };
  }
}

// ─────────────────────────────────────────────
//  EXPORTS CommonJS
// ─────────────────────────────────────────────
module.exports = {
  calculateCommission,
  recordCommission,
  markCommissionTransferred,
  processTradeCommission,
  updateUserCommissionSummary,
  getOwnerCommissionSummary,
  getUserCommissionHistory,
  getPendingCommissions,
  checkPlanOptimality,
};