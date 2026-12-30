'use strict';

const mdEscape = (s) => String(s ?? '').replace(/([_*`\[\]])/g, '\\$1');
const kb = (rows) => ({ reply_markup: { inline_keyboard: rows } });
const MENU_BTN = [{ text: '🏠 Menu', callback_data: 'main_menu' }];

async function show(ctx, text, extra = {}) {
  const opts = { parse_mode: 'Markdown', ...extra };
  if (ctx.callbackQuery) {
    try { return await ctx.editMessageText(text, opts); }
    catch (e) { if (String(e.description || e.message).includes('not modified')) return; }
  }
  return ctx.reply(text, opts);
}

const mainMenu = () => kb([
  [{ text: '🤖 Mon robot (simulation)', callback_data: 'rb_menu' }],
  [{ text: '📊 Tableau de bord', callback_data: 'dashboard' }, { text: '💼 Portefeuille', callback_data: 'portfolio' }],
  [{ text: '📡 Signaux', callback_data: 'signals' }, { text: '💎 Plans', callback_data: 'plans' }],
  [{ text: '⚙️ Paramètres', callback_data: 'settings' }, { text: '👥 Parrainage', callback_data: 'affiliate' }],
  [{ text: '❓ Aide', callback_data: 'help' }],
]);

const backMenu = () => kb([MENU_BTN]);

const HELP =
  '❓ *Aide*\n\n' +
  'Commandes : /menu /robot /signals /plans /settings /affiliate\n\n' +
  '• Le robot fonctionne en simulation : aucun ordre réel.\n' +
  "• N'active jamais le droit de retrait sur tes clés Binance.\n" +
  "• Le trading comporte un risque de perte. Aucun gain n'est garanti.\n\n" +
  'Support : @NahouriAdmin';

module.exports = { mdEscape, kb, show, mainMenu, backMenu, MENU_BTN, HELP };