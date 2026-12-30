'use strict';

const logger = require('../../utils/logger');
const db = require('../../storage/database');
const { show, mainMenu } = require('../ui');
const { handleNameInput } = require('./onboarding.handler');
const { handleKeyInput } = require('../commands/settings');

function registerMessageHandler(bot) {
  bot.on('text', async (ctx) => {
    const text = ctx.message.text || '';
    if (text.startsWith('/')) return;
    const state = (ctx.state.user && ctx.state.user.state) || null;
    try {
      if (state === 'WAITING_FIRST_NAME') return await handleNameInput(ctx, text);
      if (state === 'WAITING_API_KEY' || state === 'WAITING_SECRET_KEY') return await handleKeyInput(ctx, text, state);
      if (state) await db.updateUser(String(ctx.from.id), { state: null }); // ancien état inconnu : nettoyé
      return await show(ctx, '💬 Utilise le menu pour naviguer.', mainMenu());
    } catch (e) {
      logger.error(`[Message] ${e.message}`); // jamais le texte reçu : il peut contenir une clé
      await ctx.reply('⚠️ Une erreur est survenue. Réessaie plus tard.').catch(() => {});
    }
  });
}

module.exports = { registerMessageHandler };