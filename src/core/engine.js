'use strict';

/**
 * src/core/engine.js
 * Nahouri Bot v5.1 — Moteur de trading 24h/24
 *
 * ⚠️ RÈGLE ABSOLUE : plan Gratuit = accès COMPLET à toutes les stratégies.
 * Les plans payants réduisent UNIQUEMENT la commission sur les gains.
 *
 * Cycle engine (appelé par scheduler.js toutes les 5 min) :
 *  1. Charger tous les users actifs (tradingEnabled=true + clés Binance présentes)
 *  2. Pour chaque user → sélectionner la stratégie configurée
 *  3. Exécuter via executor.js
 *  4. Prélever la commission via commission.js
 *  5. Notifier l'utilisateur via notifier.js
 *  6. Logger les résultats dans Firestore
 *
 * v5.1 : alignement complet sur database.js (getUser, updateUser, saveTrade)
 *        et binance.js (createUserClient) — suppression appels inexistants
 */

const logger            = require('../utils/logger');
const {
  getUser,
  updateUser,
  saveTrade,
  closeTrade,
  getUserStats,
}                        = require('../storage/database');
const { createUserClient, getLivePrice } = require('../exchanges/binance');
const { executeForUser } = require('./executor');
const riskManager        = require('./risk-manager');
const notifier           = require('./notifier');

// ─── Import sécurisé des stratégies ──────────────────────────
let runDCA, runGrid, runScalping, runSwing;
try { ({ runDCA }      = require('../strategies/dca'));      } catch (_) { runDCA      = null; }
try { ({ runGrid }     = require('../strategies/grid'));     } catch (_) { runGrid     = null; }
try { ({ runScalping } = require('../strategies/scalping')); } catch (_) { runScalping = null; }
try { ({ runSwing }    = require('../strategies/swing'));    } catch (_) { runSwing    = null; }

// ─── Import sécurisé de la commission ────────────────────────
let calculateCommission, applyCommission;
try {
  ({ calculateCommission, applyCommission } = require('../monetization/commission'));
} catch (_) {
  calculateCommission = (profit) => profit * 0.07; // fallback 7% plan gratuit
  applyCommission     = null;
}

// ─── Import sécurisé Firestore (pour getAllActiveUsers) ───────
let admin;
try { admin = require('firebase-admin'); } catch (_) { admin = null; }

// ─────────────────────────────────────────────────────────────
// CONSTANTES
// ─────────────────────────────────────────────────────────────
const MAX_PARALLEL_USERS = 5;   // lots pour ne pas saturer l'API Binance
const DRAWDOWN_LIMIT     = 0.15; // 15% → kill switch automatique

// ─────────────────────────────────────────────────────────────
// ÉTAT INTERNE
// ─────────────────────────────────────────────────────────────
let _engineRunning = false;
let _lastCycleAt   = null;
let _cycleCount    = 0;

// ─────────────────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────────────────

/**
 * Récupère tous les utilisateurs actifs depuis Firestore.
 * Critères : tradingEnabled=true + binanceApiKey présent + non bloqué.
 * @returns {Promise<Array>}
 */
async function _getActiveUsers() {
  try {
    if (!admin || admin.apps.length === 0) return [];

    const db = admin.firestore();
    const snap = await db.collection('users')
      .where('tradingEnabled', '==', true)
      .where('isBlocked',      '==', false)
      .get();

    const users = [];
    snap.forEach(doc => {
      const u = doc.data();
      // Double vérification clés Binance
      if (u.binanceApiKey && u.binanceSecretKey) {
        users.push(u);
      }
    });

    return users;
  } catch (e) {
    logger.error(`[ENGINE] _getActiveUsers: ${e.message}`);
    return [];
  }
}

/**
 * Sélectionne et exécute la bonne stratégie selon user.tradingStrategy.
 * TOUS les plans ont accès à TOUTES les stratégies.
 * @param {object} user     — doc user Firestore
 * @param {object} client   — BinanceClient instancié
 * @returns {Promise<object|null>} signal de trading ou null
 */
async function _runStrategy(user, client) {
  const strategy = (user.tradingStrategy || 'dca').toLowerCase();

  logger.info(`[ENGINE] user=${user.telegramId} stratégie=${strategy} plan=${user.plan || 'gratuit'}`);

  switch (strategy) {
    case 'dca':
      if (runDCA)      return runDCA(user, client);
      break;
    case 'grid':
      if (runGrid)     return runGrid(user, client);
      break;
    case 'scalping':
      if (runScalping) return runScalping(user, client);
      break;
    case 'swing':
      if (runSwing)    return runSwing(user, client);
      break;
    default:
      logger.warn(`[ENGINE] Stratégie inconnue '${strategy}' → fallback DCA`);
      if (runDCA) return runDCA(user, client);
  }

  return null;
}

/**
 * Vérifie le drawdown global de l'utilisateur.
 * Si drawdown > DRAWDOWN_LIMIT (15%) → désactive le trading.
 * @param {object} user
 * @param {object} client
 * @returns {Promise<boolean>} true = kill switch déclenché
 */
async function _checkDrawdown(user, client) {
  try {
    if (!riskManager || typeof riskManager.checkDrawdown !== 'function') return false;

    const triggered = await riskManager.checkDrawdown(user, client, DRAWDOWN_LIMIT);
    if (triggered) {
      await updateUser(user.telegramId, { tradingEnabled: false });
      logger.warn(`[ENGINE] 🛑 Kill switch déclenché pour user=${user.telegramId} (drawdown > ${DRAWDOWN_LIMIT * 100}%)`);

      // Notification Telegram
      if (notifier && typeof notifier.sendKillSwitchAlert === 'function') {
        await notifier.sendKillSwitchAlert(user.telegramId).catch(() => {});
      }
      return true;
    }
    return false;
  } catch (e) {
    logger.error(`[ENGINE] _checkDrawdown user=${user.telegramId}: ${e.message}`);
    return false;
  }
}

/**
 * Prélève la commission sur un trade gagnant et notifie l'utilisateur.
 * @param {object} user
 * @param {object} tradeResult
 */
async function _handleCommission(user, tradeResult) {
  try {
    if (!tradeResult?.pnl || tradeResult.pnl <= 0) return;

    const commissionRate   = _getCommissionRate(user.plan);
    const commissionAmount = tradeResult.pnl * commissionRate;
    const netProfit        = tradeResult.pnl - commissionAmount;

    logger.info(
      `[ENGINE] Commission user=${user.telegramId} ` +
      `plan=${user.plan || 'gratuit'} ` +
      `taux=${(commissionRate * 100).toFixed(0)}% ` +
      `montant=${commissionAmount.toFixed(4)} USDT`
    );

    // Mise à jour stats user
    await updateUser(user.telegramId, {
      totalProfit:    (user.totalProfit    || 0) + netProfit,
      commissionPaid: (user.commissionPaid || 0) + commissionAmount,
      totalTrades:    (user.totalTrades    || 0) + 1,
      winningTrades:  (user.winningTrades  || 0) + 1,
    });

    // Notification résultat
    if (notifier && typeof notifier.sendTradeResult === 'function') {
      await notifier.sendTradeResult(user.telegramId, {
        ...tradeResult,
        commission: commissionAmount,
        netProfit,
      }).catch(() => {});
    }

  } catch (e) {
    logger.error(`[ENGINE] _handleCommission user=${user.telegramId}: ${e.message}`);
  }
}

/**
 * Retourne le taux de commission selon le plan.
 * ALIGNÉ sur le cahier des charges v5.1.
 */
function _getCommissionRate(plan) {
  const rates = {
    'gratuit':     0.07,
    'standard':    0.04,
    'vip':         0.01,
    'haute_gamme': 0.00,
  };
  return rates[plan] ?? 0.07; // défaut : plan gratuit 7%
}

// ─────────────────────────────────────────────────────────────
// MOTEUR POUR UN UTILISATEUR
// ─────────────────────────────────────────────────────────────

/**
 * Exécute un cycle de trading complet pour un utilisateur.
 * @param {object} user — doc user Firestore
 * @returns {Promise<void>}
 */
async function runForUser(user) {
  const userId = String(user.telegramId);

  try {
    // ── 1. Vérification clés Binance ──────────────────────────
    if (!user.binanceApiKey || !user.binanceSecretKey) {
      logger.warn(`[ENGINE] user=${userId} — clés Binance absentes, skip`);
      return;
    }

    // ── 2. Vérification kill switch drawdown ──────────────────
    let client;
    try {
      client = createUserClient(user);
    } catch (e) {
      logger.error(`[ENGINE] user=${userId} — impossible de créer BinanceClient: ${e.message}`);
      return;
    }

    const killTriggered = await _checkDrawdown(user, client);
    if (killTriggered) return;

    // ── 3. Exécution de la stratégie ──────────────────────────
    const signal = await _runStrategy(user, client);
    if (!signal) {
      logger.info(`[ENGINE] user=${userId} — pas de signal ce cycle`);
      await updateUser(userId, { lastCycleAt: Date.now() }).catch(() => {});
      return;
    }

    // ── 4. Exécution de l'ordre via executor.js ───────────────
    const tradeResult = await executeForUser(user, signal, client);
    if (!tradeResult) {
      logger.warn(`[ENGINE] user=${userId} — executor n'a pas exécuté l'ordre`);
      return;
    }

    // ── 5. Sauvegarde du trade en Firestore ───────────────────
    const savedTrade = await saveTrade({
      userId:    userId,
      symbol:    signal.symbol    || tradeResult.symbol,
      strategy:  signal.strategy  || user.tradingStrategy || 'dca',
      side:      signal.side      || tradeResult.side,
      amount:    signal.amount    || tradeResult.amount,
      entryPrice: tradeResult.price || signal.price,
      pnl:       tradeResult.pnl  || 0,
      pnlUsdt:   tradeResult.pnl  || 0,
    });

    // ── 6. Commission sur les gains ───────────────────────────
    if (tradeResult.pnl > 0) {
      await _handleCommission(user, tradeResult);
    } else if (tradeResult.pnl < 0) {
      // Trade perdant : mise à jour stats seulement
      await updateUser(userId, {
        totalLoss:    (user.totalLoss    || 0) + Math.abs(tradeResult.pnl),
        totalTrades:  (user.totalTrades  || 0) + 1,
        losingTrades: (user.losingTrades || 0) + 1,
      }).catch(() => {});
    }

    // ── 7. Mise à jour lastCycleAt ────────────────────────────
    await updateUser(userId, { lastCycleAt: Date.now() }).catch(() => {});

    logger.info(`[ENGINE] ✅ user=${userId} trade=${savedTrade?.id || 'n/a'} pnl=${tradeResult.pnl?.toFixed(4) || 0} USDT`);

  } catch (err) {
    logger.error(`[ENGINE] Erreur fatale user=${userId}: ${err.message}`);
  }
}

// ─────────────────────────────────────────────────────────────
// MOTEUR GLOBAL — tous les utilisateurs actifs
// ─────────────────────────────────────────────────────────────

/**
 * Lance un cycle de trading pour tous les utilisateurs actifs.
 * Traitement par lots de MAX_PARALLEL_USERS.
 * Appelé par scheduler.js toutes les 5 minutes.
 * @returns {Promise<void>}
 */
async function runEngine() {
  if (_engineRunning) {
    logger.warn('[ENGINE] ⚠️ Cycle déjà en cours — skip');
    return;
  }

  _engineRunning = true;
  _cycleCount++;
  const cycleStart = Date.now();

  logger.info(`[ENGINE] 🔄 Cycle #${_cycleCount} démarré`);

  try {
    // ── 1. Charger tous les users actifs ─────────────────────
    const users = await _getActiveUsers();

    if (!users || users.length === 0) {
      logger.info('[ENGINE] Aucun utilisateur actif avec trading activé');
      return;
    }

    logger.info(`[ENGINE] ${users.length} utilisateur(s) actif(s) — traitement par lots de ${MAX_PARALLEL_USERS}`);

    // ── 2. Traitement par lots ────────────────────────────────
    for (let i = 0; i < users.length; i += MAX_PARALLEL_USERS) {
      const batch = users.slice(i, i + MAX_PARALLEL_USERS);

      await Promise.allSettled(
        batch.map(user => runForUser(user))
      );

      const batchNum = Math.floor(i / MAX_PARALLEL_USERS) + 1;
      logger.info(`[ENGINE] Lot #${batchNum} terminé (${batch.length} users)`);
    }

    _lastCycleAt = Date.now();
    const duration = ((_lastCycleAt - cycleStart) / 1000).toFixed(1);
    logger.info(`[ENGINE] ✅ Cycle #${_cycleCount} terminé en ${duration}s (${users.length} users)`);

  } catch (err) {
    logger.error(`[ENGINE] Erreur cycle global: ${err.message}`);
  } finally {
    _engineRunning = false;
  }
}

// ─────────────────────────────────────────────────────────────
// ARRÊT PROPRE
// ─────────────────────────────────────────────────────────────

/**
 * Arrête le moteur proprement (appelé par scheduler.js ou SIGTERM).
 */
function stopEngine() {
  _engineRunning = false;
  logger.info('[ENGINE] 🛑 Moteur arrêté');
}

// ─────────────────────────────────────────────────────────────
// STATUT (dashboard admin)
// ─────────────────────────────────────────────────────────────

/**
 * Retourne l'état du moteur pour le dashboard admin.
 * @returns {Promise<object>}
 */
async function getEngineStatus() {
  try {
    let totalUsers       = 0;
    let tradingEnabled   = 0;
    let binanceConnected = 0;

    if (admin && admin.apps.length > 0) {
      const firestoreDb = admin.firestore();

      const [totalSnap, activeSnap, binanceSnap] = await Promise.all([
        firestoreDb.collection('users').count().get(),
        firestoreDb.collection('users').where('tradingEnabled', '==', true).count().get(),
        firestoreDb.collection('users').where('tradingEnabled', '==', true).where('isBlocked', '==', false).count().get(),
      ]);

      totalUsers       = totalSnap.data().count;
      tradingEnabled   = activeSnap.data().count;
      binanceConnected = binanceSnap.data().count;
    }

    return {
      status:           _engineRunning ? 'running' : 'idle',
      isRunning:        _engineRunning,
      cycleCount:       _cycleCount,
      lastCycleAt:      _lastCycleAt,
      maxParallelUsers: MAX_PARALLEL_USERS,
      drawdownLimit:    `${DRAWDOWN_LIMIT * 100}%`,
      totalUsers,
      tradingEnabled,
      binanceConnected,
      checkedAt:        Date.now(),
    };
  } catch (err) {
    return { status: 'error', error: err.message };
  }
}

// ─────────────────────────────────────────────────────────────
// EXPORTS
// ─────────────────────────────────────────────────────────────
module.exports = {
  runEngine,
  runForUser,
  stopEngine,
  getEngineStatus,
};