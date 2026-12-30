'use strict';

const logger = require('../../utils/logger');
const db = require('../../storage/database');
const { show, mainMenu, mdEscape } = require('../ui');

const WELCOME =
  "⚡ *Bienvenue sur Nahouri Bot*\n\n" +
  "Un outil d'analyse et d'automatisation de trading crypto.\n\n" +
  "🔒 Le trading réel est verrouillé pendant la mise à niveau sécurité : aucun ordre n'est envoyé.\n" +
  '🧪 Tu peux essayer la *Démo* avec de l\'argent virtuel.\n' +
  "🛡️ Le bot n'a jamais besoin du droit de retrait sur ton compte Binance.\n\n" +
  "⚠️ Le trading comporte un risque de perte. Aucun gain n'est garanti.";

async function tryReferral(ctx, id, user) {
  const m = /^ref_(\d{5,15})$/.exec(String(ctx.startPayload || ''));
  if (!m || user.onboardingDone || user.referredBy || m[1] === id) return;
  try {
    const referrer = await db.getUser(m[1], { includeSecrets: false });
    if (!referrer) return;
    await db.updateUser(id, { referredBy: m[1] });
    await db.saveReferral(m[1], id, 1);
    await db.updateAffiliateStats(m[1], { level1Count: db.increment(1) });
  } catch (e) {
    logger.warn(`[Onboarding] parrainage : ${e.message}`);
  }
}

async function handleStart(ctx) {
  const id = String(ctx.from.id);
  const user = ctx.state.user;
  await tryReferral(ctx, id, user);
  if (!user.onboardingDone) {
    await db.updateUser(id, { state: 'WAITING_FIRST_NAME', onboardingStep: 'prenom' });
    return ctx.reply(`${WELCOME}\n\n👤 *Comment t'appelles-tu ?* Envoie ton prénom (ou un pseudo).`, { parse_mode: 'Markdown' });
  }
  return show(ctx, `👋 *Bon retour ${mdEscape(user.displayName || user.firstName || '')}*\n\nQue veux-tu faire ?`, mainMenu());
}

async function handleNameInput(ctx, text) {
  const id = String(ctx.from.id);
  const name = String(text || '').replace(/[\u0000-\u001f<>*_`\[\]]/g, '').trim().slice(0, 32);
  if (name.length < 2) return ctx.reply('❌ Prénom trop court (2 caractères minimum). Réessaie.');
  await db.updateUser(id, { displayName: name, firstName: name, onboardingStep: 'done', onboardingDone: true, state: null });
  logger.info(`[Onboarding] terminé | user=${id}`);
  return ctx.reply(`✅ Enchanté *${mdEscape(name)}* !\n\nVoici ton menu :`, { parse_mode: 'Markdown', ...mainMenu() });
}

function registerOnboardingHandlers(bot) {
  bot.start(async (ctx) => {
    try { await handleStart(ctx); }
    catch (e) { logger.error(`[Onboarding] /start : ${e.message}`); await ctx.reply('⚠️ Erreur. Réessaie avec /start.').catch(() => {}); }
  });
}

module.exports = { registerOnboardingHandlers, handleStart, handleNameInput };