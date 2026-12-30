'use strict';

// src/payments/webhook.js — Nahouri Bot v7.0
// Webhook paiements NOWPayments — activation automatique du plan

const logger = require('../utils/logger');
const { verifyIpnSignature, parseOrderId } = require('./nowpayments');
const { db } = require('../storage/database');
const { getUserLang } = require('../utils/i18n');

const CONFIRMED_STATUSES = ['confirmed', 'finished', 'partially_paid'];

// ─── Handler webhook NOWPayments ──────────────────────────────────────────────
async function handleNowPaymentsWebhook(req, res) {
  try {
    const signature = req.headers['x-nowpayments-sig'];
    const body      = req.body;

    if (!verifyIpnSignature(body, signature)) {
      logger.warn('[Webhook] Signature IPN invalide');
      return res.status(401).json({ error: 'Invalid signature' });
    }

    const { payment_status, order_id, payment_id, actually_paid, pay_currency } = body;
    logger.info(`[Webhook] NOWPayments | Status=${payment_status} | Order=${order_id}`);

    if (!CONFIRMED_STATUSES.includes(payment_status)) {
      return res.status(200).json({ received: true, action: 'waiting' });
    }

    const parsed = parseOrderId(order_id);
    if (!parsed) {
      logger.error(`[Webhook] order_id invalide : ${order_id}`);
      return res.status(400).json({ error: 'Invalid order_id' });
    }

    const { telegramId, plan } = parsed;

    await activatePlan(telegramId, plan, {
      paymentId:   String(payment_id),
      amount:      actually_paid,
      currency:    pay_currency,
      provider:    'nowpayments',
      confirmedAt: new Date().toISOString(),
    });

    await notifyUser(telegramId, plan, actually_paid, pay_currency);
    await notifyOwner(telegramId, plan, actually_paid, pay_currency);

    return res.status(200).json({ received: true, action: 'plan_activated' });

  } catch (err) {
    logger.error(`[Webhook] handleNowPaymentsWebhook: ${err.message}`);
    return res.status(500).json({ error: 'Internal error' });
  }
}

// ─── Activer le plan dans Firestore ──────────────────────────────────────────
async function activatePlan(telegramId, plan, paymentData) {
  try {
    const now    = new Date().toISOString();
    const expiry = new Date();
    expiry.setMonth(expiry.getMonth() + 1);

    await db.collection('users').doc(String(telegramId)).update({
      plan,
      planActivatedAt:    now,
      planExpiresAt:      expiry.toISOString(),
      lastPayment:        paymentData,
      pendingUpgradePlan: null,
      updatedAt:          Date.now(),
    });

    await db.collection('payments').add({
      telegramId: String(telegramId),
      plan,
      status: 'confirmed',
      ...paymentData,
      createdAt: now,
    });

    logger.info(`[Webhook] Plan ${plan} activé | User=${telegramId}`);
  } catch (err) {
    logger.error(`[Webhook] activatePlan: ${err.message}`);
    throw err;
  }
}

// ─── Notifier l'utilisateur ───────────────────────────────────────────────────
async function notifyUser(telegramId, plan, amount, currency) {
  try {
    const { getTelegramBot } = require('../bot/bot');
    const bot = getTelegramBot();
    if (!bot) return;

    // Récupérer la langue de l'utilisateur
    const userDoc = await db.collection('users').doc(String(telegramId)).get();
    const lang    = userDoc.exists ? getUserLang(userDoc.data()) : 'fr';

    const labels = {
      standard:    { fr: 'Standard',    en: 'Standard'   },
      vip:         { fr: 'VIP',         en: 'VIP'        },
      haute_gamme: { fr: 'Haute Gamme', en: 'High End'   },
    };
    const rates = { standard: '4%', vip: '1%', haute_gamme: '0%' };
    const label = labels[plan]?.[lang] || plan.toUpperCase();

    await bot.telegram.sendMessage(
      telegramId,
      lang === 'en'
        ? `🎉 *Payment confirmed!*\n\n*${label}* plan successfully activated!\n\nAmount paid : *${amount} ${(currency || '').toUpperCase()}*\nNew commission : *${rates[plan] || '7%'}*\n\nValid for 1 month. Happy trading! 🚀`
        : `🎉 *Paiement confirmé !*\n\nPlan *${label}* activé avec succès !\n\nMontant payé : *${amount} ${(currency || '').toUpperCase()}*\nNouvelle commission : *${rates[plan] || '7%'}*\n\nValable 1 mois. Bon trading ! 🚀`,
      { parse_mode: 'Markdown' }
    );
  } catch (err) {
    logger.warn(`[Webhook] notifyUser ${telegramId}: ${err.message}`);
  }
}

// ─── Notifier l'admin ─────────────────────────────────────────────────────────
async function notifyOwner(telegramId, plan, amount, currency) {
  try {
    const ownerId = process.env.ADMIN_TELEGRAM_ID;
    if (!ownerId) return;
    const { getTelegramBot } = require('../bot/bot');
    const bot = getTelegramBot();
    if (!bot) return;

    await bot.telegram.sendMessage(
      ownerId,
      `💰 *Paiement reçu — NOWPayments*\n\nUser: ${telegramId}\nPlan: ${plan.toUpperCase()}\nMontant: ${amount} ${(currency || '').toUpperCase()}\n✅ Plan activé automatiquement.`,
      { parse_mode: 'Markdown' }
    );
  } catch (err) {
    logger.warn(`[Webhook] notifyOwner: ${err.message}`);
  }
}

module.exports = { handleNowPaymentsWebhook };