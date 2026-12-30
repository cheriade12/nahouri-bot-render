'use strict';

// src/payments/nowpayments.js — Nahouri Bot v7.0

const axios  = require('axios');
const crypto = require('crypto');
const logger = require('../utils/logger');

const BASE_URL = 'https://api.nowpayments.io/v1';
const BOT_URL  = process.env.APP_URL || 'https://nahouri-bot.onrender.com';

// ─── Créer un paiement abonnement ─────────────────────────────────────────────
async function createPayment({ telegramId, plan, amountUSD, currency = 'usdttrc20' }) {
  try {
    const planLabels = {
      standard:    { label: 'Standard',    fcfa: 3000  },
      vip:         { label: 'VIP',         fcfa: 7000  },
      haute_gamme: { label: 'Haute Gamme', fcfa: 12000 },
    };
    const p = planLabels[plan];
    if (!p) throw new Error(`Plan inconnu : ${plan}`);

    const response = await axios.post(
      `${BASE_URL}/payment`,
      {
        price_amount:      amountUSD,
        price_currency:    'usd',
        pay_currency:      currency,
        order_id:          `nahouri_${telegramId}_${plan}_${Date.now()}`,
        order_description: `Nahouri Bot - Plan ${p.label}`,
        ipn_callback_url:  `${BOT_URL}/webhooks/nowpayments`,
        success_url:       `https://t.me/${process.env.BOT_USERNAME || 'NahouriBot'}`,
        cancel_url:        `https://t.me/${process.env.BOT_USERNAME || 'NahouriBot'}`,
      },
      {
        headers: { 'x-api-key': process.env.NOWPAYMENTS_API_KEY, 'Content-Type': 'application/json' },
        timeout: 10000,
      }
    );

    logger.info(`[NOWPayments] Paiement créé | User=${telegramId} | Plan=${plan} | ID=${response.data.payment_id}`);
    return response.data;

  } catch (err) {
    logger.error(`[NOWPayments] createPayment: ${err.response?.data?.message || err.message}`);
    return null;
  }
}

// ─── Créer un paiement retrait (adresse intermédiaire) ────────────────────────
async function createWithdrawalPayment({ telegramId, amountUSDT, currency = 'usdttrc20' }) {
  try {
    const response = await axios.post(
      `${BASE_URL}/payment`,
      {
        price_amount:      amountUSDT,
        price_currency:    'usdttrc20',
        pay_currency:      currency,
        order_id:          `withdrawal_${telegramId}_${Date.now()}`,
        order_description: `Nahouri Bot - Retrait ${telegramId}`,
        ipn_callback_url:  `${BOT_URL}/webhooks/withdrawal`,
        success_url:       `https://t.me/${process.env.BOT_USERNAME || 'NahouriBot'}`,
        cancel_url:        `https://t.me/${process.env.BOT_USERNAME || 'NahouriBot'}`,
      },
      {
        headers: { 'x-api-key': process.env.NOWPAYMENTS_API_KEY, 'Content-Type': 'application/json' },
        timeout: 10000,
      }
    );

    logger.info(`[NOWPayments] Retrait créé | User=${telegramId} | Montant=${amountUSDT} USDT`);
    return response.data;

  } catch (err) {
    logger.error(`[NOWPayments] createWithdrawalPayment: ${err.response?.data?.message || err.message}`);
    return null;
  }
}

// ─── Vérifier statut paiement ─────────────────────────────────────────────────
async function getPaymentStatus(paymentId) {
  try {
    const response = await axios.get(`${BASE_URL}/payment/${paymentId}`, {
      headers: { 'x-api-key': process.env.NOWPAYMENTS_API_KEY },
      timeout: 8000,
    });
    return response.data;
  } catch (err) {
    logger.error(`[NOWPayments] getPaymentStatus: ${err.message}`);
    return null;
  }
}

// ─── Envoyer un payout (retrait vers adresse user) ────────────────────────────
async function sendPayout({ address, amount, currency = 'trx' }) {
  try {
    const response = await axios.post(
      `${BASE_URL}/payout`,
      {
        ipn_callback_url: `${BOT_URL}/webhooks/withdrawal`,
        withdrawals: [{
          address,
          currency,
          amount: String(amount),
          ipn_callback_url: `${BOT_URL}/webhooks/withdrawal`,
        }],
      },
      {
        headers: {
          'x-api-key':    process.env.NOWPAYMENTS_API_KEY,
          'x-payments-key': process.env.NOWPAYMENTS_PAYOUT_KEY || process.env.NOWPAYMENTS_API_KEY,
          'Content-Type': 'application/json',
        },
        timeout: 15000,
      }
    );
    logger.info(`[NOWPayments] Payout envoyé | Adresse=${address} | Montant=${amount}`);
    return response.data;
  } catch (err) {
    logger.error(`[NOWPayments] sendPayout: ${err.response?.data?.message || err.message}`);
    return null;
  }
}

// ─── Currencies disponibles ───────────────────────────────────────────────────
async function getAvailableCurrencies() {
  try {
    const response = await axios.get(`${BASE_URL}/currencies`, {
      headers: { 'x-api-key': process.env.NOWPAYMENTS_API_KEY },
      timeout: 8000,
    });
    return response.data.currencies || [];
  } catch (err) {
    logger.error(`[NOWPayments] getAvailableCurrencies: ${err.message}`);
    return ['usdttrc20', 'btc', 'eth', 'usdterc20', 'bnbbsc'];
  }
}

// ─── Vérifier la signature IPN ────────────────────────────────────────────────
function verifyIpnSignature(body, receivedSignature) {
  try {
    const secret = process.env.NOWPAYMENTS_IPN_SECRET;
    if (!secret) return false;
    const sortedBody = JSON.stringify(sortObject(body));
    const hmac = crypto.createHmac('sha512', secret).update(sortedBody).digest('hex');
    return hmac === receivedSignature;
  } catch (err) {
    logger.error(`[NOWPayments] verifyIpnSignature: ${err.message}`);
    return false;
  }
}

function sortObject(obj) {
  if (typeof obj !== 'object' || obj === null) return obj;
  if (Array.isArray(obj)) return obj.map(sortObject);
  return Object.keys(obj).sort().reduce((acc, key) => {
    acc[key] = sortObject(obj[key]);
    return acc;
  }, {});
}

// ─── Parser order_id ──────────────────────────────────────────────────────────
function parseOrderId(orderId) {
  try {
    const parts = orderId.split('_');
    if (parts.length < 4 || parts[0] !== 'nahouri') return null;
    return {
      telegramId: parts[1],
      plan:       parts[2] === 'haute' ? 'haute_gamme' : parts[2],
    };
  } catch { return null; }
}

// ─── Prix USD par plan ────────────────────────────────────────────────────────
function getPlanPriceUSD(plan) {
  const prices = { standard: 20, vip: 25, haute_gamme: 35 };
  return prices[plan] || null;
}

module.exports = {
  createPayment,
  createWithdrawalPayment,
  getPaymentStatus,
  sendPayout,
  getAvailableCurrencies,
  verifyIpnSignature,
  parseOrderId,
  getPlanPriceUSD,
};