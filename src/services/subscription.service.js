'use strict';

// src/services/subscription.service.js
// Nahouri Bot v6.0 — Gestion abonnements et plans

const {
  saveSubscription,
  getPendingSubscriptions,
  approveSubscription,
  getUser,
  updateUser,
} = require('../storage/database');
const logger = require('../utils/logger');

// ─── Plans disponibles ────────────────────────────────────────────────────────
const PLANS = {
  gratuit: {
    label:      'Gratuit',
    prix:       0,
    prixLabel:  '0 FCFA',
    commission: 0.07,
    emoji:      '🆓',
  },
  standard: {
    label:      'Standard',
    prix:       3000,
    prixLabel:  '3 000 FCFA',
    commission: 0.04,
    emoji:      '⭐',
  },
  vip: {
    label:      'VIP',
    prix:       7000,
    prixLabel:  '7 000 FCFA',
    commission: 0.01,
    emoji:      '💎',
  },
  haute_gamme: {
    label:      'Haute Gamme',
    prix:       12000,
    prixLabel:  '12 000 FCFA',
    commission: 0.00,
    emoji:      '🏆',
  },
};

// ─── Méthodes de paiement ─────────────────────────────────────────────────────
const PAYMENT_METHODS = {
  orange_money:  { label: 'Orange Money',  code: '*144*10*74512280*[montant]#' },
  moov_money:    { label: 'Moov Money',    code: '*555*2*1*60798725*[montant]#' },
  telecel_money: { label: 'Telecel Money', code: '*808*2*1*58768397*[montant]#' },
  wave:          { label: 'Wave',          code: '74512280' },
  whatsapp:      { label: 'WhatsApp',      code: '+226 74512280' },
  // Crypto (Phase 2)
  nowpayments:   { label: 'Crypto (NOWPayments)', code: 'WEBHOOK_AUTO' },
  coingate:      { label: 'Crypto (CoinGate)',     code: 'WEBHOOK_AUTO' },
};

// ─── Récupérer l'abonnement actuel d'un utilisateur ──────────────────────────
async function getSubscription(telegramId) {
  try {
    const user = await getUser(telegramId);
    if (!user) return null;

    return {
      plan:                  user.plan || 'gratuit',
      status:                user.subscriptionActive ? 'active' : 'inactive',
      expiresAt:             user.subscriptionExpiresAt || null,
      subscriptionActive:    user.subscriptionActive || false,
    };
  } catch (err) {
    logger.error(`[subscription.service] getSubscription: ${err.message}`);
    return null;
  }
}

// ─── Créer une demande d'abonnement (en attente de validation) ────────────────
async function requestSubscription(telegramId, plan, paymentMethod) {
  try {
    if (!PLANS[plan])           throw new Error(`Plan invalide : ${plan}`);
    if (!PAYMENT_METHODS[paymentMethod]) throw new Error(`Méthode invalide : ${paymentMethod}`);

    const planInfo    = PLANS[plan];
    const paymentInfo = PAYMENT_METHODS[paymentMethod];

    const sub = await saveSubscription({
      userId:       String(telegramId),
      plan,
      planLabel:    planInfo.label,
      prix:         planInfo.prixLabel,
      paymentMethod,
      paymentLabel: paymentInfo.label,
      paymentCode:  paymentInfo.code,
      status:       'pending',
    });

    logger.info(`[subscription.service] Demande abonnement ${plan} pour ${telegramId} via ${paymentMethod}`);
    return sub;
  } catch (err) {
    logger.error(`[subscription.service] requestSubscription: ${err.message}`);
    return null;
  }
}

// ─── Valider un abonnement (action admin) ─────────────────────────────────────
async function validateSubscription(telegramId, plan, durationDays = 30) {
  try {
    if (!PLANS[plan]) throw new Error(`Plan invalide : ${plan}`);

    const result = await approveSubscription(telegramId, plan, durationDays);
    if (!result) throw new Error('Impossible de mettre à jour le plan');

    logger.info(`[subscription.service] Abonnement ${plan} validé pour ${telegramId} — ${durationDays} jours`);
    return true;
  } catch (err) {
    logger.error(`[subscription.service] validateSubscription: ${err.message}`);
    return false;
  }
}

// ─── Rétrograder vers gratuit (expiration ou annulation) ──────────────────────
async function downgradeToFree(telegramId) {
  try {
    await updateUser(telegramId, {
      plan:                  'gratuit',
      subscriptionActive:    false,
      subscriptionExpiresAt: null,
    });
    logger.info(`[subscription.service] ${telegramId} rétrogradé au plan gratuit`);
    return true;
  } catch (err) {
    logger.error(`[subscription.service] downgradeToFree: ${err.message}`);
    return false;
  }
}

// ─── Vérifier si l'abonnement est encore actif ────────────────────────────────
async function checkSubscriptionStatus(telegramId) {
  try {
    const user = await getUser(telegramId);
    if (!user) return { active: false, plan: 'gratuit', daysLeft: 0 };

    if (user.plan === 'gratuit') {
      return { active: true, plan: 'gratuit', daysLeft: null };
    }

    const now       = Date.now();
    const expiresAt = user.subscriptionExpiresAt || 0;
    const isActive  = user.subscriptionActive && expiresAt > now;

    if (!isActive) {
      await downgradeToFree(telegramId);
      return { active: false, plan: 'gratuit', daysLeft: 0, expired: true };
    }

    const daysLeft = Math.ceil((expiresAt - now) / 86400000);
    return { active: true, plan: user.plan, daysLeft, expiresAt };
  } catch (err) {
    logger.error(`[subscription.service] checkSubscriptionStatus: ${err.message}`);
    return { active: false, plan: 'gratuit', daysLeft: 0 };
  }
}

// ─── Récupérer les abonnements en attente (admin) ─────────────────────────────
async function fetchPendingSubscriptions() {
  try {
    return await getPendingSubscriptions();
  } catch (err) {
    logger.error(`[subscription.service] fetchPendingSubscriptions: ${err.message}`);
    return [];
  }
}

// ─── Instructions de paiement pour un plan ────────────────────────────────────
function getPaymentInstructions(plan, paymentMethod) {
  const planInfo    = PLANS[plan];
  const paymentInfo = PAYMENT_METHODS[paymentMethod];
  if (!planInfo || !paymentInfo) return null;

  return {
    plan,
    planLabel:    planInfo.label,
    prix:         planInfo.prixLabel,
    commission:   `${(planInfo.commission * 100).toFixed(0)}%`,
    paymentMethod,
    paymentLabel: paymentInfo.label,
    paymentCode:  paymentInfo.code,
  };
}

// ─── Vue d'ensemble des plans ─────────────────────────────────────────────────
function getPlansOverview() {
  return Object.entries(PLANS).map(([key, plan]) => ({
    id:         key,
    label:      plan.label,
    prix:       plan.prixLabel,
    commission: `${(plan.commission * 100).toFixed(0)}%`,
    emoji:      plan.emoji,
  }));
}

module.exports = {
  getSubscription,
  requestSubscription,
  validateSubscription,
  downgradeToFree,
  checkSubscriptionStatus,
  fetchPendingSubscriptions,
  getPaymentInstructions,
  getPlansOverview,
  PLANS,
  PAYMENT_METHODS,
};