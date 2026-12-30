'use strict';

// src/services/leaderboard.service.js
// Nahouri Bot v6.0 — Leaderboard mensuel anonyme
// Fonctionnalité 6 : classement des meilleurs traders du mois

const { db }    = require('../storage/database');
const logger    = require('../utils/logger');

// ─── Générer le leaderboard du mois ──────────────────────────────────────────
async function getMonthlyLeaderboard(limit = 10) {
  try {
    const now        = new Date();
    const startMonth = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
    const endMonth   = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59).toISOString();

    // Récupérer tous les trades du mois
    const snap = await db.collection('trades')
      .where('createdAt', '>=', startMonth)
      .where('createdAt', '<=', endMonth)
      .get();

    if (snap.empty) return [];

    // Agréger par utilisateur
    const userStats = {};
    for (const doc of snap.docs) {
      const trade = doc.data();
      const uid   = trade.telegramId;
      if (!userStats[uid]) {
        userStats[uid] = { telegramId: uid, totalPnl: 0, trades: 0, wins: 0 };
      }
      userStats[uid].totalPnl += parseFloat(trade.pnl || 0);
      userStats[uid].trades   += 1;
      if ((trade.pnl || 0) > 0) userStats[uid].wins += 1;
    }

    // Trier par PnL décroissant
    const sorted = Object.values(userStats)
      .filter(u => u.totalPnl > 0) // Seulement les profitables
      .sort((a, b) => b.totalPnl - a.totalPnl)
      .slice(0, limit);

    // Anonymiser et enrichir
    const leaderboard = [];
    for (let i = 0; i < sorted.length; i++) {
      const entry   = sorted[i];
      const winRate = entry.trades > 0 ? Math.round((entry.wins / entry.trades) * 100) : 0;

      // Récupérer le pseudo anonymisé
      let pseudo = `Trader #${i + 1}`;
      try {
        const userDoc = await db.collection('users').doc(String(entry.telegramId)).get();
        if (userDoc.exists) {
          const name = userDoc.data().displayName || userDoc.data().firstName || '';
          // Anonymiser : garder les 2 premières lettres + ***
          pseudo = name.length >= 2
            ? name.substring(0, 2) + '***'
            : `Trader #${i + 1}`;
        }
      } catch (_) {}

      leaderboard.push({
        rank:     i + 1,
        pseudo,
        totalPnl: parseFloat(entry.totalPnl.toFixed(2)),
        trades:   entry.trades,
        winRate,
      });
    }

    return leaderboard;
  } catch (err) {
    logger.error(`[Leaderboard] getMonthlyLeaderboard: ${err.message}`);
    return [];
  }
}

// ─── Formater le leaderboard pour Telegram ───────────────────────────────────
function formatLeaderboard(leaderboard) {
  if (!leaderboard.length) {
    return `*Leaderboard du mois*\n\nAucun trader profitable ce mois pour le moment.\n\nSois le premier ! 🚀`;
  }

  const now   = new Date();
  const mois  = now.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
  const medals = ['🥇', '🥈', '🥉'];

  let text = `*Leaderboard - ${mois}*\n_Top traders du mois (anonymes)_\n\n`;

  for (const entry of leaderboard) {
    const medal = medals[entry.rank - 1] || `${entry.rank}.`;
    text +=
      `${medal} *${entry.pseudo}*\n` +
      `   Gain : *+${entry.totalPnl} USDT*\n` +
      `   Trades : ${entry.trades} | Win rate : ${entry.winRate}%\n\n`;
  }

  text += `_Classement mis a jour en temps reel_\n_Identites protegees — donnees anonymes_`;
  return text;
}

// ─── Rang personnel d'un utilisateur ─────────────────────────────────────────
async function getUserRank(telegramId) {
  try {
    const leaderboard = await getMonthlyLeaderboard(100);
    const entry = leaderboard.find(e => {
      // On ne peut pas retrouver telegramId car c'est anonymisé — on cherche via stats
      return true; // Simplifié — retourner le rang global
    });

    // Calculer directement les stats du user
    const now        = new Date();
    const startMonth = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
    const snap = await db.collection('trades')
      .where('telegramId', '==', String(telegramId))
      .where('createdAt', '>=', startMonth)
      .get();

    if (snap.empty) return null;

    const trades  = snap.docs.map(d => d.data());
    const totalPnl = trades.reduce((a, t) => a + (t.pnl || 0), 0);
    const wins     = trades.filter(t => t.pnl > 0).length;
    const winRate  = Math.round((wins / trades.length) * 100);

    // Trouver le rang
    const rank = leaderboard.findIndex(e => e.totalPnl <= totalPnl) + 1;

    return {
      totalPnl: parseFloat(totalPnl.toFixed(2)),
      trades:   trades.length,
      winRate,
      rank:     rank || leaderboard.length + 1,
    };
  } catch (err) {
    logger.error(`[Leaderboard] getUserRank: ${err.message}`);
    return null;
  }
}

module.exports = { getMonthlyLeaderboard, formatLeaderboard, getUserRank };