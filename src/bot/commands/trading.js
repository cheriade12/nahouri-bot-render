'use strict';

const { show, kb, MENU_BTN } = require('../ui');

async function tradingCommand(ctx) {
  const text =
    '🤖 *Trading*\n\n' +
    '🔒 *Verrouillé* pendant la mise à niveau sécurité.\n' +
    "Aucun ordre n'est envoyé à Binance, même si tes clés sont enregistrées.\n\n" +
    'Prochaines étapes : moteur unique, limites de risque, simulation sur prix réels, puis test, puis réel limité. Chaque étape est validée avant d\'être ouverte.\n\n' +
    '🧪 En attendant : essaie la *Démo* (argent virtuel).';
  return show(ctx, text, kb([[{ text: '🧪 Démo', callback_data: 'demo_activate' }, { text: '⚙️ Paramètres', callback_data: 'settings' }], MENU_BTN]));
}

module.exports = { tradingCommand, handleTradeCallback: tradingCommand, handleTradeTextMessage: async () => false };