'use strict';
const db = require('../../storage/database');
const keys = require('../../robot/keys');
const { show, kb, MENU_BTN, mdEscape } = require('../ui');
const { planOrDefault } = require('../../config/plans');

const appButton = () => (process.env.MINIAPP_URL
  ? [{ text: '🔑 Connecter Binance', web_app: { url: `${process.env.MINIAPP_URL.replace(/\/$/, '')}/app` } }]
  : [{ text: '🤖 Mon robot', callback_data: 'rb_menu' }]);

async function settingsCommand(ctx) {
  const user = await db.getUser(String(ctx.from.id), { includeSecrets: false });
  if (!user) return show(ctx, 'Tape /start pour créer ton compte.', kb([MENU_BTN]));
  return show(ctx,
    `⚙️ *Paramètres*\n\n👤 ${mdEscape(user.displayName || user.firstName || 'Trader')}\n` +
    `🏷️ Plan : ${planOrDefault(user.plan).label}\n` +
    `🔗 Binance : ${user.binanceConnected ? '✅ connecté' : '❌ non connecté'}\n\n` +
    'Les clés se saisissent uniquement dans la Mini App, jamais dans la discussion.',
    kb([appButton(), [{ text: '🔌 Déconnecter', callback_data: 'remove_api' }],
      [{ text: '💎 Plans', callback_data: 'plans' }], MENU_BTN]));
}

async function handleKeyInput(ctx) {
  try { await ctx.deleteMessage(); } catch (_) { /* déjà supprimé */ }
  await db.updateUser(String(ctx.from.id), { state: null, tempApiKey: null });
  return ctx.reply('🔒 N’envoie jamais de clé ici. Utilise la Mini App (📈 Robot).');
}

async function handleSettingsCallback(ctx) {
  const id = String(ctx.from.id);
  const data = ctx.callbackQuery ? ctx.callbackQuery.data : '';
  if (data === 'remove_api') {
    return show(ctx, '🔌 *Déconnecter Binance ?*\n\nToutes tes clés seront supprimées.',
      kb([[{ text: '✅ Oui', callback_data: 'confirm_remove_api' }, { text: '❌ Non', callback_data: 'settings' }]]));
  }
  if (data === 'confirm_remove_api') {
    await keys.remove(id);
    await db.updateUser(id, { binanceApiKey: null, binanceSecretKey: null, tempApiKey: null, state: null, binanceConnected: false });
    return show(ctx, '✅ Clés supprimées.', kb([MENU_BTN]));
  }
  return settingsCommand(ctx);
}

module.exports = { settingsCommand, handleSettingsCallback, handleKeyInput };