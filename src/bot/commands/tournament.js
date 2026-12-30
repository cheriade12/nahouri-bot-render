'use strict';

/**
 * src/bot/commands/tournament.js — Nahouri Bot v7.0
 * Tournois hebdomadaires — classement ROI% — prix 50/25/10 USDT
 */

const logger = require('../../utils/logger');
const db     = require('../../storage/database');
const { t, getUserLang } = require('../../utils/i18n');
const { getTournamentKeyboard } = require('../../utils/keyboard');

const PRIZE_1 = parseFloat(process.env.TOURNAMENT_PRIZE_POOL   || 50);
const PRIZE_2 = parseFloat(process.env.TOURNAMENT_SECOND_PRIZE || 25);
const PRIZE_3 = parseFloat(process.env.TOURNAMENT_THIRD_PRIZE  || 10);

// ─── Semaine courante ─────────────────────────────────────────────────────────
function _currentWeek() {
  const now  = new Date();
  const year = now.getFullYear();
  const jan1 = new Date(year, 0, 1);
  const week = Math.ceil(((now - jan1) / 86400000 + jan1.getDay() + 1) / 7);
  return `${year}-W${String(week).padStart(2, '0')}`;
}

// ─── Helper envoi/édition ─────────────────────────────────────────────────────
function _send(ctx, text, extra = {}) {
  const opts = { parse_mode: 'Markdown', ...extra };
  if (ctx.callbackQuery) {
    return ctx.editMessageText(text, opts).catch(() => ctx.reply(text, opts));
  }
  return ctx.reply(text, opts);
}

// ─── Calculer le ROI de la semaine pour un user ───────────────────────────────
async function _getUserWeeklyROI(telegramId) {
  try {
    const now       = new Date();
    const monday    = new Date(now);
    monday.setDate(now.getDate() - now.getDay() + 1);
    monday.setHours(0, 0, 0, 0);

    const snap = await db.db.collection('trades')
      .where('userId',   '==', String(telegramId))
      .where('status',   '==', 'closed')
      .where('closedAt', '>=', monday.getTime())
      .get();

    let totalPnl    = 0;
    let totalInvested = 0;
    let totalTrades = 0;

    snap.forEach(doc => {
      const t = doc.data();
      totalPnl      += parseFloat(t.pnlUsdt || t.pnl || 0);
      totalInvested += parseFloat(t.amount  || t.notional || 0);
      totalTrades++;
    });

    const roi = totalInvested > 0 ? (totalPnl / totalInvested) * 100 : 0;
    return { roi, totalTrades, totalPnl, totalInvested };
  } catch (err) {
    logger.warn(`[Tournament] _getUserWeeklyROI ${telegramId}: ${err.message}`);
    return { roi: 0, totalTrades: 0, totalPnl: 0, totalInvested: 0 };
  }
}

// ─── Mettre à jour le classement du user ──────────────────────────────────────
async function updateTournamentRanking(telegramId) {
  try {
    const week   = _currentWeek();
    const stats  = await _getUserWeeklyROI(telegramId);
    if (stats.totalTrades === 0) return;

    const user = await db.getUser(telegramId);
    const name = user?.displayName || user?.firstName || `User${String(telegramId).slice(-4)}`;

    // Vérifier si une entrée existe déjà pour ce user cette semaine
    const existing = await db.db.collection('tournament_rankings')
      .where('week',   '==', week)
      .where('userId', '==', String(telegramId))
      .limit(1)
      .get();

    if (!existing.empty) {
      await existing.docs[0].ref.update({
        roi:         stats.roi,
        totalTrades: stats.totalTrades,
        totalPnl:    stats.totalPnl,
        name,
        updatedAt:   Date.now(),
      });
    } else {
      await db.db.collection('tournament_rankings').add({
        week,
        userId:      String(telegramId),
        name,
        roi:         stats.roi,
        totalTrades: stats.totalTrades,
        totalPnl:    stats.totalPnl,
        rank:        999,
        prize:       0,
        createdAt:   Date.now(),
        updatedAt:   Date.now(),
      });
    }

    // Recalculer les rangs
    await _recalculateRanks(week);

  } catch (err) {
    logger.error(`[Tournament] updateTournamentRanking: ${err.message}`);
  }
}

// ─── Recalculer les rangs de la semaine ───────────────────────────────────────
async function _recalculateRanks(week) {
  try {
    const snap = await db.db.collection('tournament_rankings')
      .where('week', '==', week)
      .get();

    const entries = snap.docs.map(doc => ({ id: doc.id, ref: doc.ref, ...doc.data() }));
    entries.sort((a, b) => (b.roi || 0) - (a.roi || 0));

    const prizes = [PRIZE_1, PRIZE_2, PRIZE_3];
    const batch  = db.db.batch();

    entries.forEach((entry, i) => {
      batch.update(entry.ref, {
        rank:      i + 1,
        prize:     prizes[i] || 0,
        updatedAt: Date.now(),
      });
    });

    await batch.commit();
  } catch (err) {
    logger.error(`[Tournament] _recalculateRanks: ${err.message}`);
  }
}

// ─── COMMANDE PRINCIPALE /tournament ─────────────────────────────────────────
async function tournamentCommand(ctx) {
  const telegramId = String(ctx.from?.id);

  try {
    const user = await db.getUser(telegramId);
    const lang = getUserLang(user);
    const week = _currentWeek();

    // Mettre à jour le ROI du user avant d'afficher
    await updateTournamentRanking(telegramId).catch(() => {});

    // Récupérer le classement
    const snap = await db.db.collection('tournament_rankings')
      .where('week', '==', week)
      .orderBy('rank', 'asc')
      .limit(10)
      .get();

    const rankings = snap.docs.map(doc => doc.data());

    if (!rankings.length) {
      return _send(ctx,
        lang === 'en'
          ? `🏆 *Weekly Tournament*\n\nWeek : *${week}*\n\n📭 No participants yet.\n\nStart trading to join the rankings!\n\n🥇 1st : *${PRIZE_1} USDT*\n🥈 2nd : *${PRIZE_2} USDT*\n🥉 3rd : *${PRIZE_3} USDT*\n\n_Monday 00:00 → Sunday 23:59 (UTC)_\n_Ranking based on ROI% (not absolute capital)_`
          : `🏆 *Tournoi Hebdomadaire*\n\nSemaine : *${week}*\n\n📭 Aucun participant pour le moment.\n\nLancez le trading pour rejoindre le classement !\n\n🥇 1er : *${PRIZE_1} USDT*\n🥈 2e : *${PRIZE_2} USDT*\n🥉 3e : *${PRIZE_3} USDT*\n\n_Lundi 00:00 → Dimanche 23:59 (UTC)_\n_Classement basé sur le ROI% (pas le capital absolu)_`,
        getTournamentKeyboard(lang)
      );
    }

    // Trouver le rang du user
    const myEntry = rankings.find(r => r.userId === String(telegramId));
    const myRank  = myEntry ? myEntry.rank : null;

    const medals = ['🥇', '🥈', '🥉'];

    let rankText = '';
    rankings.forEach((r, i) => {
      const medal    = medals[i] || `${i + 1}.`;
      const prizeStr = r.prize ? ` (+${r.prize} USDT)` : '';
      const isMe     = r.userId === String(telegramId) ? ' ← *vous*' : '';
      rankText +=
        `${medal} *${r.name || `User${String(r.userId).slice(-4)}`}*${prizeStr}${isMe}\n` +
        `   ROI : *${(r.roi || 0).toFixed(2)}%* | Trades : ${r.totalTrades || 0}\n\n`;
    });

    let myRankText = '';
    if (myRank) {
      const myRoi   = myEntry?.roi || 0;
      const myPrize = myEntry?.prize || 0;
      myRankText = lang === 'en'
        ? `\n━━━━━━━━━━━━━━━━━\n📊 *Your rank : #${myRank}* (ROI : ${myRoi.toFixed(2)}%)${myPrize ? `\n💰 Current prize : *${myPrize} USDT*` : ''}`
        : `\n━━━━━━━━━━━━━━━━━\n📊 *Votre classement : #${myRank}* (ROI : ${myRoi.toFixed(2)}%)${myPrize ? `\n💰 Prix en cours : *${myPrize} USDT*` : ''}`;
    } else {
      myRankText = lang === 'en'
        ? `\n━━━━━━━━━━━━━━━━━\n📊 *You are not in the rankings yet.*\nStart trading this week to participate!`
        : `\n━━━━━━━━━━━━━━━━━\n📊 *Vous n'êtes pas encore classé.*\nLancez le trading cette semaine pour participer !`;
    }

    const msg = lang === 'en'
      ? `🏆 *Weekly Tournament — Week ${week}*\n\n` +
        `🥇 1st : *${PRIZE_1} USDT* | 🥈 2nd : *${PRIZE_2} USDT* | 🥉 3rd : *${PRIZE_3} USDT*\n\n` +
        `*Current rankings :*\n\n${rankText}` +
        `_Ranking based on ROI% — Monday to Sunday (UTC)_` +
        myRankText
      : `🏆 *Tournoi Hebdomadaire — Semaine ${week}*\n\n` +
        `🥇 1er : *${PRIZE_1} USDT* | 🥈 2e : *${PRIZE_2} USDT* | 🥉 3e : *${PRIZE_3} USDT*\n\n` +
        `*Classement actuel :*\n\n${rankText}` +
        `_Classement basé sur le ROI% — Lundi au Dimanche (UTC)_` +
        myRankText;

    return _send(ctx, msg, getTournamentKeyboard(lang));

  } catch (err) {
    logger.error(`[Tournament] tournamentCommand: ${err.message}`);
    return ctx.reply(t('error', 'fr'));
  }
}

// ─── Historique des tournois ──────────────────────────────────────────────────
async function showTournamentHistory(ctx) {
  const telegramId = String(ctx.from?.id);
  try {
    const user = await db.getUser(telegramId);
    const lang = getUserLang(user);

    // Récupérer les 4 dernières semaines
    const snap = await db.db.collection('tournament_rankings')
      .where('userId', '==', String(telegramId))
      .orderBy('createdAt', 'desc')
      .limit(4)
      .get();

    if (snap.empty) {
      return _send(ctx,
        lang === 'en'
          ? `📜 *Tournament history*\n\nYou have not participated in any tournament yet.\n\nStart trading to appear in the rankings!`
          : `📜 *Historique des tournois*\n\nVous n'avez pas encore participé à un tournoi.\n\nLancez le trading pour apparaître dans le classement !`,
        { reply_markup: { inline_keyboard: [[{ text: lang === 'en' ? '◀️ Back' : '◀️ Retour', callback_data: 'tournament' }]] }}
      );
    }

    const medals = ['🥇', '🥈', '🥉'];
    let msg = lang === 'en' ? `📜 *Your tournament history*\n\n` : `📜 *Votre historique tournois*\n\n`;

    snap.docs.forEach(doc => {
      const r      = doc.data();
      const medal  = medals[(r.rank || 999) - 1] || `#${r.rank}`;
      const prize  = r.prize ? ` (+${r.prize} USDT)` : '';
      const week   = r.week || 'N/A';
      msg +=
        `${medal} ${lang === 'en' ? 'Week' : 'Semaine'} *${week}*${prize}\n` +
        `ROI : *${(r.roi || 0).toFixed(2)}%* | ` +
        `${lang === 'en' ? 'Trades' : 'Trades'} : ${r.totalTrades || 0} | ` +
        `${lang === 'en' ? 'Rank' : 'Rang'} : #${r.rank || '?'}\n\n`;
    });

    return _send(ctx, msg, {
      reply_markup: {
        inline_keyboard: [
          [{ text: lang === 'en' ? '🏆 Current tournament' : '🏆 Tournoi actuel', callback_data: 'tournament_current' }],
          [{ text: lang === 'en' ? '◀️ Back'               : '◀️ Retour',          callback_data: 'tournament'         }],
        ],
      },
    });

  } catch (err) {
    logger.error(`[Tournament] showTournamentHistory: ${err.message}`);
    return ctx.reply(t('error', 'fr'));
  }
}

module.exports = {
  tournamentCommand,
  showTournamentHistory,
  updateTournamentRanking,
  _currentWeek,
};