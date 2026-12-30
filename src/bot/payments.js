'use strict';
const logger = require('../utils/logger');
const billing = require('../robot/billing');
const { PLANS } = require('../config/plans');
const { isAdminId } = require('./guards');

function parse(payload) {
  const [kind, plan, id] = String(payload || '').split(':');
  return kind === 'plan' && PLANS[plan]?.stars > 0 ? { plan, id } : null;
}

async function paid(ctx) {
  const pay = ctx.message.successful_payment;
  const order = parse(pay.invoice_payload);
  const id = String(ctx.from.id);
  for (let i = 0; order && i < 3; i++) {
    try {
      await billing.activate(id, pay.telegram_payment_charge_id, order.plan, pay.total_amount);
      return ctx.reply(`✅ Paiement reçu. Plan ${PLANS[order.plan].label} actif 30 jours.`);
    } catch (e) {
      logger.error(`[Stars] activation ${id} ${pay.telegram_payment_charge_id} : ${e.message}`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  await ctx.telegram.sendMessage(process.env.ADMIN_TELEGRAM_ID,
    `⚠️ Paiement NON activé\nUtilisateur ${id}\nRéférence ${pay.telegram_payment_charge_id}`).catch(() => {});
  return ctx.reply('⚠️ Paiement reçu mais activation retardée. Le support est prévenu : /paysupport');
}

function register(bot) {
  bot.on('pre_checkout_query', async (ctx) => {
    const q = ctx.preCheckoutQuery;
    const order = parse(q.invoice_payload);
    const ok = order && order.id === String(q.from.id) && q.currency === 'XTR' && q.total_amount === PLANS[order.plan].stars;
    await ctx.answerPreCheckoutQuery(!!ok, ok ? undefined : 'Commande expirée, recommence depuis /plans');
  });
  bot.on('message', (ctx, next) => (ctx.message.successful_payment ? paid(ctx) : next()));

  bot.action(/^buy_(standard|vip)$/, async (ctx) => {
    await ctx.answerCbQuery().catch(() => {});
    const p = PLANS[ctx.match[1]];
    await ctx.replyWithInvoice({
      title: `Nahouri ${p.id.toUpperCase()} — 30 jours`,
      description: `${p.features.join(', ')}. Simulation uniquement, aucun gain garanti.`,
      payload: `plan:${p.id}:${ctx.from.id}`,
      provider_token: '',
      currency: 'XTR',
      prices: [{ label: '30 jours', amount: p.stars }],
    });
  });
  bot.command('paysupport', (ctx) => ctx.reply('Problème de paiement : écris à @NahouriAdmin avec la date et le montant.'));
  bot.command('refund', async (ctx) => {
    if (!isAdminId(ctx.from.id)) return;
    const [, userId, charge] = ctx.message.text.split(' ');
    if (!userId || !charge) return ctx.reply('Usage : /refund ID_UTILISATEUR REFERENCE');
    try {
      await ctx.telegram.callApi('refundStarPayment', { user_id: Number(userId), telegram_payment_charge_id: charge });
      await billing.revoke(userId, charge);
      await billing.expire();
      return ctx.reply('✅ Remboursé.');
    } catch (e) { return ctx.reply(`Échec : ${e.message}`); }
  });
}

module.exports = { register };