'use strict';

/**
 * src/bot/commands/avis.js — Nahouri Bot v7.0
 * Système Notes & Avis : commande manuelle /avis + invite automatique
 * (l'invite auto est déclenchée depuis trading.engine.js tous les N trades fermés)
 */

const { db, updateUser, getUser } = require('../../storage/database');
const logger = require('../../utils/logger');
const { t, getUserLang } = require('../../utils/i18n');

const MAX_COMMENT_LENGTH = 500;

// ─── Helper envoi/édition (même pattern que trading.js) ───────────────────────
function _send(ctx, text, extra = {}) {
  const opts = { parse_mode: 'Markdown', ...extra };
  if (ctx.callbackQuery) {
    return ctx.editMessageText(text, opts).catch(() => ctx.reply(text, opts));
  }
  return ctx.reply(text, opts);
}

function _starsKeyboard() {
  return {
    reply_markup: { inline_keyboard: [
      [{ text: '⭐',         callback_data: 'avis_rate_1' }],
      [{ text: '⭐⭐',       callback_data: 'avis_rate_2' }],
      [{ text: '⭐⭐⭐',     callback_data: 'avis_rate_3' }],
      [{ text: '⭐⭐⭐⭐',   callback_data: 'avis_rate_4' }],
      [{ text: '⭐⭐⭐⭐⭐', callback_data: 'avis_rate_5' }],
    ]},
  };
}

// ─── COMMANDE /avis ───────────────────────────────────────────────────────────
async function avisCommand(ctx) {
  const userId = String(ctx.from.id);
  try {
    const user = await getUser(userId);
    const lang = getUserLang(user);

    if (!user) {
      return ctx.reply(
        lang === 'en'
          ? '⚠️ Type /start to create your account first.'
          : '⚠️ Tape /start pour créer ton compte avant de laisser un avis.'
      );
    }

    const text = lang === 'en'
      ? `⭐ *Rate Nahouri Bot*\n\nHow would you rate your experience so far?`
      : `⭐ *Donne ton avis sur Nahouri Bot*\n\nComment évalues-tu ton expérience jusqu'ici ?`;

    return _send(ctx, text, _starsKeyboard());
  } catch (err) {
    logger.error(`[Avis] avisCommand: ${err.message}`);
    return ctx.reply(t('error', 'fr'));
  }
}

// ─── CALLBACKS ────────────────────────────────────────────────────────────────
async function handleAvisCallback(ctx) {
  const userId = String(ctx.from.id);
  const data   = ctx.callbackQuery?.data || '';

  try {
    const user = await getUser(userId);
    const lang = getUserLang(user);

    if (!user) {
      await ctx.answerCbQuery(lang === 'en' ? 'Session expired — type /start' : 'Session expirée — tape /start');
      return;
    }

    // ── Sélection de la note ──────────────────────────────────────────
    if (data.startsWith('avis_rate_')) {
      const rating = parseInt(data.replace('avis_rate_', ''), 10);
      if (![1, 2, 3, 4, 5].includes(rating)) {
        await ctx.answerCbQuery(lang === 'en' ? 'Invalid rating' : 'Note invalide');
        return;
      }

      await updateUser(userId, { pendingAvisRating: rating, state: 'WAITING_AVIS_COMMENT' });
      await ctx.answerCbQuery(`${'⭐'.repeat(rating)}`);

      const text = lang === 'en'
        ? `${'⭐'.repeat(rating)}\n\nThanks! Want to add a comment? Send it now, or skip.`
        : `${'⭐'.repeat(rating)}\n\nMerci ! Tu veux ajouter un commentaire ? Envoie-le maintenant, ou passe cette étape.`;

      return _send(ctx, text, { reply_markup: { inline_keyboard: [
        [{ text: lang === 'en' ? '⏭️ Skip' : '⏭️ Passer', callback_data: 'avis_skip_comment' }],
      ]}});
    }

    // ── Passer le commentaire ─────────────────────────────────────────
    if (data === 'avis_skip_comment') {
      const rating = user.pendingAvisRating;
      if (!rating) {
        await ctx.answerCbQuery(lang === 'en' ? 'Session expired' : 'Session expirée');
        return;
      }
      await _finalizeReview(userId, rating, null, user.avisSource || 'manual');
      await ctx.answerCbQuery();
      return _send(ctx,
        lang === 'en'
          ? `🙏 *Thank you for your feedback!*\n\nYour rating helps us improve Nahouri Bot.`
          : `🙏 *Merci pour ton avis !*\n\nTa note nous aide à améliorer Nahouri Bot.`,
        { reply_markup: { inline_keyboard: [
          [{ text: lang === 'en' ? '🏠 Menu' : '🏠 Menu', callback_data: 'main_menu' }],
        ]}}
      );
    }

    await ctx.answerCbQuery();

  } catch (err) {
    logger.error(`[Avis] handleAvisCallback: ${err.message}`);
    await ctx.answerCbQuery(t('error', 'fr'));
  }
}

// ─── COMMENTAIRE TEXTE (appelé depuis message.handler.js) ─────────────────────
async function handleAvisCommentText(ctx, telegramId, text, lang = 'fr') {
  try {
    const user   = await getUser(telegramId);
    const rating = user?.pendingAvisRating;

    if (!rating) {
      await updateUser(telegramId, { state: null });
      return ctx.reply(lang === 'en' ? '⚠️ Session expired. Type /avis to start again.' : '⚠️ Session expirée. Tape /avis pour recommencer.');
    }

    const comment = text.trim().slice(0, MAX_COMMENT_LENGTH);
    await _finalizeReview(telegramId, rating, comment, user.avisSource || 'manual');

    return ctx.reply(
      lang === 'en'
        ? `🙏 *Thank you for your feedback!*\n\nYour rating and comment help us improve Nahouri Bot.`
        : `🙏 *Merci pour ton avis !*\n\nTa note et ton commentaire nous aident à améliorer Nahouri Bot.`,
      {
        parse_mode: 'Markdown',
        reply_markup: { inline_keyboard: [
          [{ text: lang === 'en' ? '🏠 Menu' : '🏠 Menu', callback_data: 'main_menu' }],
        ]},
      }
    );
  } catch (err) {
    logger.error(`[Avis] handleAvisCommentText: ${err.message}`);
    return ctx.reply(t('error', lang));
  }
}

// ─── Enregistrement final en base ─────────────────────────────────────────────
async function _finalizeReview(telegramId, rating, comment, source) {
  try {
    await db.collection('reviews').add({
      telegramId: String(telegramId),
      rating,
      comment: comment || null,
      source: source || 'manual',
      createdAt: Date.now(),
    });
    await updateUser(telegramId, {
      pendingAvisRating: null,
      avisSource:        null,
      state:             null,
      lastAvisAt:        Date.now(),
    });
    logger.info(`[Avis] Avis enregistré | User=${telegramId} | Note=${rating}/5 | Source=${source}`);
  } catch (err) {
    logger.error(`[Avis] _finalizeReview: ${err.message}`);
  }
}

module.exports = {
  avisCommand,
  handleAvisCallback,
  handleAvisCommentText,
};