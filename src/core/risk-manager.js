/**
 * NAHOURI BOT v5.0 — src/core/risk-manager.js
 * Gestion des risques : stop-loss automatique, kill switch 15%, limites de drawdown.
 * CommonJS — require/module.exports
 */

'use strict';

const db = require('../storage/database');

// ─── Constantes ───────────────────────────────────────────────────────────────

const KILL_SWITCH_THRESHOLD   = 0.15;   // -15% du capital → kill switch global
const DEFAULT_STOP_LOSS_PCT   = 0.05;   // -5% par défaut par trade
const DEFAULT_TAKE_PROFIT_PCT = 0.10;   // +10% par défaut par trade
const MAX_DAILY_LOSS_PCT      = 0.10;   // -10% perte journalière max
const DRAWDOWN_CHECK_INTERVAL = 60_000; // 1 min entre chaque vérification drawdown

// Cache local pour éviter de spammer Firebase
const _killSwitchCache = new Map(); // userId → { active: bool, ts: number }
const CACHE_TTL        = 30_000;    // 30 s

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Calcule le PnL % entre prix d'entrée et prix actuel.
 * @param {number} entryPrice
 * @param {number} currentPrice
 * @param {'BUY'|'SELL'} side
 * @returns {number} ex: -0.07 = -7%
 */
function calcPnlPct(entryPrice, currentPrice, side) {
  if (!entryPrice || entryPrice === 0) return 0;
  if (side === 'BUY')  return (currentPrice - entryPrice) / entryPrice;
  if (side === 'SELL') return (entryPrice - currentPrice) / entryPrice;
  return 0;
}

/**
 * Retourne les pertes réalisées + latentes du jour pour un utilisateur.
 * @param {string} userId
 * @param {object[]} openTrades
 * @param {Function} getPriceFunc   async (symbol) => number
 * @returns {Promise<number>} perte totale en USDT (valeur négative si perte)
 */
async function getDailyLoss(userId, openTrades, getPriceFunc) {
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);

  // Pertes réalisées aujourd'hui
  const closedToday = await db.getClosedTradesAfter(userId, todayStart.getTime());
  const realizedLoss = closedToday.reduce((acc, t) => acc + (t.pnl || 0), 0);

  // Pertes latentes sur positions ouvertes
  let unrealizedLoss = 0;
  for (const trade of openTrades) {
    try {
      const currentPrice = await getPriceFunc(trade.symbol);
      const pnl = calcPnlPct(trade.entryPrice, currentPrice, trade.side) * trade.notional;
      if (pnl < 0) unrealizedLoss += pnl;
    } catch (_) { /* prix indisponible — on ignore */ }
  }

  return realizedLoss + unrealizedLoss;
}

// ─── checkKillSwitch ──────────────────────────────────────────────────────────

/**
 * Vérifie si le kill switch est actif pour un utilisateur.
 * Utilise un cache 30 s pour limiter les lectures Firebase.
 *
 * @param {string} userId
 * @returns {Promise<boolean>}
 */
async function checkKillSwitch(userId) {
  const cached = _killSwitchCache.get(userId);
  if (cached && Date.now() - cached.ts < CACHE_TTL) {
    return cached.active;
  }

  try {
    const user  = await db.getUser(userId);
    const active = !!(user?.killSwitch === true);
    _killSwitchCache.set(userId, { active, ts: Date.now() });
    return active;
  } catch (_) {
    return false; // En cas d'erreur DB, on laisse trader (fail-open)
  }
}

// ─── activateKillSwitch ───────────────────────────────────────────────────────

/**
 * Active le kill switch pour un utilisateur et le notifie.
 *
 * @param {string} userId
 * @param {string} reason
 * @returns {Promise<void>}
 */
async function activateKillSwitch(userId, reason) {
  console.error(`[risk-manager] 🚨 KILL SWITCH activé — user=${userId} | raison: ${reason}`);

  try {
    await db.updateUser(userId, {
      killSwitch:         true,
      killSwitchReason:   reason,
      killSwitchAt:       Date.now(),
      tradingEnabled:     false,
    });

    // Invalider le cache
    _killSwitchCache.set(userId, { active: true, ts: Date.now() });

    // Enregistrer un événement d'audit
    await db.logEvent(userId, 'KILL_SWITCH_ACTIVATED', { reason, ts: Date.now() });
  } catch (e) {
    console.error('[risk-manager] activateKillSwitch DB error :', e.message);
  }
}

// ─── deactivateKillSwitch ─────────────────────────────────────────────────────

/**
 * Désactive le kill switch (action manuelle admin/user).
 *
 * @param {string} userId
 * @returns {Promise<void>}
 */
async function deactivateKillSwitch(userId) {
  try {
    await db.updateUser(userId, {
      killSwitch:       false,
      killSwitchReason: null,
      tradingEnabled:   true,
    });
    _killSwitchCache.set(userId, { active: false, ts: Date.now() });
    await db.logEvent(userId, 'KILL_SWITCH_DEACTIVATED', { ts: Date.now() });
    console.log(`[risk-manager] ✅ Kill switch désactivé — user=${userId}`);
  } catch (e) {
    console.error('[risk-manager] deactivateKillSwitch DB error :', e.message);
  }
}

// ─── checkStopLoss ────────────────────────────────────────────────────────────

/**
 * Vérifie si un trade doit être stoppé (stop-loss ou take-profit atteint).
 *
 * @param {object} trade         { tradeId, symbol, side, entryPrice, stopLoss, takeProfit, notional }
 * @param {number} currentPrice
 * @returns {{ shouldClose: boolean, reason?: string }}
 */
function checkStopLoss(trade, currentPrice) {
  const pnlPct = calcPnlPct(trade.entryPrice, currentPrice, trade.side);

  // Stop-loss personnalisé ou par défaut
  const slThreshold = trade.stopLoss
    ? -Math.abs(trade.stopLoss)
    : -DEFAULT_STOP_LOSS_PCT;

  // Take-profit personnalisé ou par défaut
  const tpThreshold = trade.takeProfit
    ? Math.abs(trade.takeProfit)
    : DEFAULT_TAKE_PROFIT_PCT;

  if (pnlPct <= slThreshold) {
    return {
      shouldClose: true,
      reason: `Stop-loss atteint : ${(pnlPct * 100).toFixed(2)}% (seuil ${(slThreshold * 100).toFixed(2)}%)`,
    };
  }

  if (pnlPct >= tpThreshold) {
    return {
      shouldClose: true,
      reason: `Take-profit atteint : ${(pnlPct * 100).toFixed(2)}% (seuil ${(tpThreshold * 100).toFixed(2)}%)`,
    };
  }

  return { shouldClose: false };
}

// ─── checkDrawdown ────────────────────────────────────────────────────────────

/**
 * Vérifie le drawdown global de l'utilisateur.
 * Active le kill switch si perte > KILL_SWITCH_THRESHOLD (15%) ou > MAX_DAILY_LOSS_PCT (10%/jour).
 *
 * @param {string}   userId
 * @param {number}   capitalUsdt     Capital total déposé en USDT
 * @param {object[]} openTrades      Positions ouvertes
 * @param {Function} getPriceFunc    async (symbol) => number
 * @returns {Promise<{ killSwitchActivated: boolean, drawdownPct: number }>}
 */
async function checkDrawdown(userId, capitalUsdt, openTrades, getPriceFunc) {
  if (!capitalUsdt || capitalUsdt <= 0) {
    return { killSwitchActivated: false, drawdownPct: 0 };
  }

  // ── Drawdown global (toutes positions réalisées cumulées) ──
  let totalPnl = 0;
  try {
    const allClosed = await db.getAllClosedTrades(userId);
    totalPnl = allClosed.reduce((acc, t) => acc + (t.pnl || 0), 0);
  } catch (_) {}

  // Positions latentes ouvertes
  for (const trade of openTrades) {
    try {
      const currentPrice = await getPriceFunc(trade.symbol);
      const pnl = calcPnlPct(trade.entryPrice, currentPrice, trade.side) * trade.notional;
      totalPnl += pnl;
    } catch (_) {}
  }

  const drawdownPct = totalPnl / capitalUsdt; // négatif si perte

  // ── Kill switch 15% global ──
  if (drawdownPct <= -KILL_SWITCH_THRESHOLD) {
    const reason = `Drawdown global ${(drawdownPct * 100).toFixed(2)}% ≥ seuil -${KILL_SWITCH_THRESHOLD * 100}%`;
    await activateKillSwitch(userId, reason);
    return { killSwitchActivated: true, drawdownPct };
  }

  // ── Limite perte journalière 10% ──
  const dailyLoss = await getDailyLoss(userId, openTrades, getPriceFunc);
  const dailyLossPct = dailyLoss / capitalUsdt;

  if (dailyLossPct <= -MAX_DAILY_LOSS_PCT) {
    const reason = `Perte journalière ${(dailyLossPct * 100).toFixed(2)}% ≥ seuil -${MAX_DAILY_LOSS_PCT * 100}%`;
    await activateKillSwitch(userId, reason);
    return { killSwitchActivated: true, drawdownPct };
  }

  return { killSwitchActivated: false, drawdownPct };
}

// ─── monitorOpenTrades ────────────────────────────────────────────────────────

/**
 * Surveille toutes les positions ouvertes d'un utilisateur.
 * Déclenche stop-loss / take-profit si nécessaire.
 * Appelé par le scheduler toutes les minutes.
 *
 * @param {string}   userId
 * @param {Function} getPriceFunc    async (symbol) => number
 * @param {Function} closePositionFn async (userId, tradeId) => void  [depuis executor.js]
 * @returns {Promise<{ closed: number, checked: number }>}
 */
async function monitorOpenTrades(userId, getPriceFunc, closePositionFn) {
  let checked = 0;
  let closed  = 0;

  // Kill switch déjà actif → on ne monitore pas
  if (await checkKillSwitch(userId)) {
    return { checked: 0, closed: 0 };
  }

  let openTrades = [];
  try {
    openTrades = await db.getOpenTradesForUser(userId);
  } catch (e) {
    console.error(`[risk-manager] monitorOpenTrades DB error user=${userId} :`, e.message);
    return { checked: 0, closed: 0 };
  }

  for (const trade of openTrades) {
    checked++;
    try {
      const currentPrice = await getPriceFunc(trade.symbol);
      const { shouldClose, reason } = checkStopLoss(trade, currentPrice);

      if (shouldClose) {
        console.log(`[risk-manager] 🔴 Fermeture trade ${trade.tradeId} — ${reason}`);
        await closePositionFn(userId, trade.tradeId);
        await db.logEvent(userId, 'TRADE_AUTO_CLOSED', { tradeId: trade.tradeId, reason, ts: Date.now() });
        closed++;
      }
    } catch (e) {
      console.error(`[risk-manager] Erreur surveillance trade ${trade.tradeId} :`, e.message);
    }
  }

  return { checked, closed };
}

// ─── getRiskStatus ────────────────────────────────────────────────────────────

/**
 * Retourne un résumé de l'état des risques pour un utilisateur.
 * Utilisé par le dashboard et la commande /portfolio.
 *
 * @param {string} userId
 * @returns {Promise<object>}
 */
async function getRiskStatus(userId) {
  try {
    const user       = await db.getUser(userId);
    const openTrades = await db.getOpenTradesForUser(userId);

    return {
      killSwitchActive:    !!(user?.killSwitch),
      killSwitchReason:    user?.killSwitchReason || null,
      tradingEnabled:      !!(user?.tradingEnabled),
      openPositions:       openTrades.length,
      stopLossDefault:     `${(DEFAULT_STOP_LOSS_PCT * 100).toFixed(0)}%`,
      takeProfitDefault:   `${(DEFAULT_TAKE_PROFIT_PCT * 100).toFixed(0)}%`,
      killSwitchThreshold: `${(KILL_SWITCH_THRESHOLD * 100).toFixed(0)}%`,
      dailyLossLimit:      `${(MAX_DAILY_LOSS_PCT * 100).toFixed(0)}%`,
    };
  } catch (e) {
    return { error: e.message };
  }
}

// ─── Exports ──────────────────────────────────────────────────────────────────

module.exports = {
  checkKillSwitch,
  activateKillSwitch,
  deactivateKillSwitch,
  checkStopLoss,
  checkDrawdown,
  monitorOpenTrades,
  getRiskStatus,
  // Constantes exposées pour les tests
  KILL_SWITCH_THRESHOLD,
  DEFAULT_STOP_LOSS_PCT,
  DEFAULT_TAKE_PROFIT_PCT,
  MAX_DAILY_LOSS_PCT,
};