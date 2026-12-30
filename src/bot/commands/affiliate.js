'use strict';

const db = require('../../storage/database');
const { show, kb, MENU_BTN } = require('../ui');

async function affiliateCommand(ctx) {
  const id = String(ctx.from.id);
  const username = (ctx.botInfo && ctx.botInfo.username) || process.env.BOT_USERNAME;
  const stats = (await db.getAffiliateStats(id)) || {};
  const link = username ? `https://t.me/${username}?start=ref_${id}` : null;

  const text =
    '👥 *Parrainage*\n\n' +
    (link ? `🔗 Ton lien :\n\`${link}\`\n\n` : '🔗 Lien indisponible pour le moment.\n\n') +
    `👤 Filleuls : *${stats.level1Count || 0}*\n\n` +
    '🎁 Récompense prévue : 1 mois de plan Standard offert pour 3 filleuls actifs (activation automatique bientôt).\n' +
    "Aucun paiement en argent n'est promis.";
  return show(ctx, text, kb([MENU_BTN]));
}

module.exports = { affiliateCommand };