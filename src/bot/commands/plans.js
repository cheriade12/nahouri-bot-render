'use strict';
const { show, kb, MENU_BTN } = require('../ui');
const { PLANS } = require('../../config/plans');
const billing = require('../../robot/billing');

async function plansCommand(ctx) {
  const current = await billing.access(ctx.from.id);
  const blocks = ['gratuit', 'standard', 'vip'].map((id) => {
    const p = PLANS[id];
    return `${p.label}${current.id === id ? ' ✅' : ''} — *${p.stars ? `${p.stars} Stars / 30 jours` : '0'}*\n` +
      p.features.map((f) => `   • ${f}`).join('\n');
  });
  return show(ctx, `💎 *Plans*\n\n${blocks.join('\n\n')}\n\n_Robot en simulation. Aucun gain garanti. Paiement sans renouvellement automatique._`,
    kb([[{ text: `⭐ Standard — ${PLANS.standard.stars} Stars`, callback_data: 'buy_standard' }],
      [{ text: `👑 VIP — ${PLANS.vip.stars} Stars`, callback_data: 'buy_vip' }], MENU_BTN]));
}

module.exports = { plansCommand };