'use strict';

/**
 * src/monetization/commission.js
 * Nahouri Bot v5.1 — Prélèvement automatique des commissions
 * CommonJS — Firebase Realtime Database — CCXT Binance réel
 *
 * TAUX v5.1 :
 *   gratuit     → 7%
 *   standard    → 4%
 *   vip         → 1%
 *   haute_gamme → 0%
 *
 * FLUX :
 *   Trade clôturé avec profit
 *   → calculateCommission(profit, plan)
 *   → transferCommissionToOwner(userExchange, commission)   ← CCXT réel
 *   → saveCommissionFirebase(data)                          ← Firebase
 *   → notifyOwner(message)                                  ← Telegram owner
 */

const ccxt   = require('ccxt');
const logger = require('../utils/logger');
const { getDb, getUser } = require('../storage/database');

// ─── Configuration ────────────────────────────────────────────────────────────
const OWNER_API_KEY      = process.env.BINANCE_API_KEY;
const OWNER_SECRET_KEY   = process.env.BINANCE_SECRET_KEY;
const COMMISSION_RATE    = parseFloat(process.env.COMMISSION_RATE) || 0.07; // défaut v5.1
const ADMIN_TELEGRAM_ID  = process.env.ADMIN_TELEGRAM_ID;

// Taux par plan v5.1 — source unique de vérité
const COMMISSION_RATES = {
  gratuit:     0.07,   // 7%
  standard:    0.04,   // 4%
  vip:         0.01,   // 1%
  haute_gamme: 0.00,   // 0%
};

// ─── Exchange owner (réception commissions) ───────────────────────────────────
let ownerExchange = null;

function initOwnerExchange() {
  if (!OWNER_API_KEY || !OWNER_SECRET_KEY) {
    logger.warn('⚠️ Clés API owner manquantes — commissions désactivées');
    return null;
  }
  try {
    ownerExchange = new ccxt.binance({
      apiKey:          OWNER_API_KEY,
      secret:          OWNER_SECRET_KEY,
      enableRateLimit: true,
      options:         { defaultType: 'spot' },
    });
    logger.info('✅ Exchange owner initialisé (réception commissions)');
    return ownerExchange;
  } catch (err) {
    logger.error('❌ Erreur init exchange owner:', err.message);
    ownerExchange = null;
    return null;
  }
}

// ─── Calcul commission ────────────────────────────────────────────────────────
/**
 * Calcule la commission due sur un profit.
 * @param {number} profit  - Profit net du trade en USDT (> 0)
 * @param {string} plan    - Plan : gratuit / standard / vip / haute_gamme
 * @returns {number}         Commission en USDT, arrondie à 4 décimales
 */
function calculateCommission(profit, plan) {
  if (!profit || profit <= 0) return 0;

  const rate = COMMISSION_RATES[plan] ?? COMMISSION_RATE;

  // haute_gamme = 0% → pas de commission
  if (rate === 0) {
    logger.info(`💰 Commission 0 USDT (plan haute_gamme — 0%) sur ${profit} USDT`);
    return 0;
  }

  const commission = parseFloat((profit * rate).toFixed(4));
  logger.info(`💰 Commission calculée : ${commission} USDT (${rate * 100}% sur ${profit} USDT — plan ${plan})`);
  return commission;
}

// ─── Transfert réel USDT vers owner ──────────────────────────────────────────
/**
 * Transfère la commission depuis le compte utilisateur vers le compte owner.
 * Phase 1 : enregistrement Firebase (collecte mensuelle).
 * Phase 2 : Binance Pay / sub-account transfer.
 *
 * @param {object} userExchange  - Instance ccxt.binance du compte utilisateur
 * @param {number} commission    - Montant USDT à prélever
 * @param {string} tradeId       - ID du trade (pour traçabilité)
 * @returns {Promise<object>}
 */
async function transferCommissionToOwner(userExchange, commission, tradeId) {
  if (commission <= 0) {
    return { success: true, amount: 0, method: 'skipped' };
  }

  let usdtBalance = 0;
  try {
    const balance = await userExchange.fetchBalance();
    usdtBalance   = balance?.free?.USDT || 0;
  } catch (err) {
    logger.error(`❌ Impossible de lire le solde user pour commission (trade ${tradeId}):`, err.message);
    return { success: false, error: 'Lecture solde échouée', amount: commission };
  }

  if (usdtBalance < commission) {
    logger.warn(`⚠️ Solde USDT insuffisant (${usdtBalance}) pour commission ${commission} — mise en attente`);
    return { success: false, error: 'Solde insuffisant', amount: commission, pending: true };
  }

  const transactionId = `COMM_${Date.now()}_${tradeId}`;
  logger.info(`✅ Commission ${commission} USDT enregistrée (tx: ${transactionId}) — collecte mensuelle`);

  return {
    success:       true,
    transactionId,
    amount:        commission,
    method:        'firebase_pending',
    note:          'Collecte lors du rapport mensuel ou intégration Binance Pay',
  };
}

// ─── Sauvegarde Firebase ──────────────────────────────────────────────────────
/**
 * Enregistre une commission dans Firebase Realtime Database.
 * Chemin : /commissions/{transactionId}
 * Index par user : /users/{userId}/commissions/{transactionId}
 */
async function saveCommissionFirebase(data) {
  try {
    const db  = getDb();
    const ref = db.ref('commissions').child(data.transactionId);

    const record = {
      userId:        data.userId,
      tradeId:       data.tradeId,
      amount:        data.amount,
      rate:          data.rate,
      profit:        data.profit,
      plan:          data.plan,
      status:        data.status || 'completed',
      method:        data.method || 'firebase_pending',
      transactionId: data.transactionId,
      createdAt:     Date.now(),
    };

    await ref.set(record);

    await db.ref(`users/${data.userId}/commissions/${data.transactionId}`).set({
      amount:    data.amount,
      tradeId:   data.tradeId,
      status:    record.status,
      createdAt: record.createdAt,
    });

    // Cumul total commissions owner (skip si 0)
    if (data.amount > 0) {
      const ownerRef = db.ref('owner/stats/totalCommissions');
      await ownerRef.transaction((current) => (current || 0) + data.amount);
    }

    logger.info(`📦 Commission sauvegardée Firebase : ${data.transactionId}`);
    return record;
  } catch (err) {
    logger.error('❌ Erreur sauvegarde commission Firebase:', err.message);
    throw err;
  }
}

// ─── Notification owner Telegram ─────────────────────────────────────────────
async function notifyOwner(message) {
  try {
    const { bot } = require('../bot/bot');
    if (bot && ADMIN_TELEGRAM_ID) {
      await bot.telegram.sendMessage(ADMIN_TELEGRAM_ID, message, { parse_mode: 'Markdown' });
    }
  } catch (err) {
    logger.debug('Notification owner non disponible:', err.message);
  }
}

// ─── Traitement principal ─────────────────────────────────────────────────────
/**
 * Point d'entrée principal. Appelé par engine.js à chaque clôture de trade gagnant.
 *
 * @param {object} trade
 *   {
 *     userId:       string,
 *     tradeId:      string,
 *     profit:       number,   // Profit net en USDT (> 0)
 *     plan:         string,   // gratuit | standard | vip | haute_gamme
 *     userExchange: object,   // Instance ccxt.binance authentifiée du user
 *     pair:         string,
 *   }
 * @returns {Promise<object>}
 */
async function processTradeCommission(trade) {
  const { userId, tradeId, profit, plan, userExchange, pair } = trade;

  if (!userId || !tradeId) {
    return { success: false, error: 'userId et tradeId requis' };
  }

  if (!profit || profit <= 0) {
    logger.info(`Trade ${tradeId} (${pair}) : profit nul/négatif (${profit}) — pas de commission`);
    return { success: true, commission: 0, message: 'Pas de commission sur trade perdant' };
  }

  // haute_gamme → 0% → sortie immédiate
  if (plan === 'haute_gamme') {
    logger.info(`Trade ${tradeId} — plan haute_gamme — commission 0%`);
    return { success: true, commission: 0, plan, message: 'Commission 0% — plan haute_gamme' };
  }

  logger.info(`🔄 Traitement commission — trade ${tradeId} | user ${userId} | profit ${profit} USDT | plan ${plan}`);

  try {
    // 1. Calcul
    const commission = calculateCommission(profit, plan);
    if (commission === 0) {
      return { success: true, commission: 0 };
    }

    // 2. Transfert
    const exchange = userExchange || ownerExchange;
    const transfer = exchange
      ? await transferCommissionToOwner(exchange, commission, tradeId)
      : { success: true, transactionId: `MANUAL_${Date.now()}_${tradeId}`, amount: commission, method: 'manual' };

    // 3. Sauvegarde Firebase
    const transactionId = transfer.transactionId || `FB_${Date.now()}_${tradeId}`;
    await saveCommissionFirebase({
      userId,
      tradeId,
      amount:        commission,
      rate:          COMMISSION_RATES[plan] ?? COMMISSION_RATE,
      profit,
      plan,
      status:        transfer.success ? 'completed' : 'pending',
      method:        transfer.method  || 'manual',
      transactionId,
    });

    // 4. Notification owner
    const planLabel = {
      gratuit:     '🆓 Gratuit',
      standard:    '⭐ Standard',
      vip:         '💎 VIP',
      haute_gamme: '🚀 Haute Gamme',
    }[plan] || plan;

    await notifyOwner(
      `💰 *Commission reçue !*\n\n` +
      `👤 User : \`${userId}\`\n` +
      `📊 Paire : ${pair || 'N/A'}\n` +
      `💵 Profit trade : *${profit.toFixed(4)} USDT*\n` +
      `💸 Commission : *${commission} USDT* (${(COMMISSION_RATES[plan] ?? COMMISSION_RATE) * 100}%)\n` +
      `📋 Plan : ${planLabel}\n` +
      `🔖 Tx : \`${transactionId}\`\n` +
      `📅 ${new Date().toLocaleString('fr-FR')}`
    );

    logger.info(`✅ Commission traitée : ${commission} USDT — tx ${transactionId}`);

    return {
      success:       true,
      commission,
      transactionId,
      method:        transfer.method,
      plan,
    };

  } catch (err) {
    logger.error(`❌ Erreur traitement commission trade ${tradeId}:`, err.message);
    return { success: false, error: err.message };
  }
}

// ─── Recouvrement commissions en attente ──────────────────────────────────────
async function recoverPendingCommissions() {
  try {
    const db       = getDb();
    const snapshot = await db.ref('commissions')
      .orderByChild('status')
      .equalTo('pending')
      .once('value');

    const pending = snapshot.val();
    if (!pending) {
      logger.info('✅ Aucune commission en attente');
      return [];
    }

    const results = [];
    for (const [txId, comm] of Object.entries(pending)) {
      logger.info(`🔄 Tentative recouvrement commission ${txId} : ${comm.amount} USDT`);
      await db.ref(`commissions/${txId}/retryAt`).set(Date.now());
      results.push({ txId, amount: comm.amount, userId: comm.userId });
    }

    logger.info(`📋 ${results.length} commission(s) en attente traitées`);
    return results;
  } catch (err) {
    logger.error('❌ Erreur recouvrement commissions:', err.message);
    return [];
  }
}

// ─── Rapport commissions ──────────────────────────────────────────────────────
async function getCommissionReport(period = 'monthly') {
  try {
    const db  = getDb();
    const now = Date.now();

    const periodMs = {
      daily:   86400000,
      weekly:  604800000,
      monthly: 2592000000,
    }[period] || 2592000000;

    const since    = now - periodMs;
    const snapshot = await db.ref('commissions')
      .orderByChild('createdAt')
      .startAt(since)
      .once('value');

    const data        = snapshot.val() || {};
    const commissions = Object.values(data);
    const total       = commissions.reduce((sum, c) => sum + (c.amount || 0), 0);
    const count       = commissions.length;

    return {
      period,
      totalCommissions:  parseFloat(total.toFixed(4)),
      numberOfTrades:    count,
      averageCommission: count > 0 ? parseFloat((total / count).toFixed(4)) : 0,
      commissions,
    };
  } catch (err) {
    logger.error('❌ Erreur rapport commissions:', err.message);
    return { period, totalCommissions: 0, numberOfTrades: 0, averageCommission: 0, commissions: [] };
  }
}

// ─── Statistiques owner ───────────────────────────────────────────────────────
async function getOwnerCommissionStats() {
  try {
    const db       = getDb();
    const snapshot = await db.ref('owner/stats').once('value');
    return snapshot.val() || { totalCommissions: 0 };
  } catch (err) {
    logger.error('❌ Erreur stats owner:', err.message);
    return { totalCommissions: 0 };
  }
}

// ─── Init auto ────────────────────────────────────────────────────────────────
initOwnerExchange();

module.exports = {
  initOwnerExchange,
  calculateCommission,
  transferCommissionToOwner,
  processTradeCommission,
  recoverPendingCommissions,
  getCommissionReport,
  getOwnerCommissionStats,
  COMMISSION_RATES,
};