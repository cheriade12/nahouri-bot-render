'use strict';

// src/services/user.service.js
// Nahouri Bot v6.0 — Gestion utilisateurs Firebase

const {
  getUser,
  createUser,
  updateUser,
  saveBinanceKeys,
  updateUserTradingConfig,
  getUserStats,
} = require('../storage/database');
const logger = require('../utils/logger'); // ✅ CORRIGÉ : ../ et non ../../

// ─── Récupérer ou créer un utilisateur ───────────────────────────────────────
async function getOrCreateUser(telegramId, userData = {}) {
  try {
    let user = await getUser(telegramId);
    if (!user) {
      user = await createUser(telegramId, userData);
      logger.info(`[user.service] Nouvel utilisateur créé : ${telegramId}`);
    }
    return user;
  } catch (err) {
    logger.error(`[user.service] getOrCreateUser: ${err.message}`);
    return null;
  }
}

// ─── Récupérer un utilisateur ─────────────────────────────────────────────────
async function fetchUser(telegramId) {
  try {
    return await getUser(telegramId);
  } catch (err) {
    logger.error(`[user.service] fetchUser: ${err.message}`);
    return null;
  }
}

// ─── Mettre à jour le profil utilisateur ─────────────────────────────────────
async function updateProfile(telegramId, data) {
  try {
    return await updateUser(telegramId, data);
  } catch (err) {
    logger.error(`[user.service] updateProfile: ${err.message}`);
    return null;
  }
}

// ─── Sauvegarder les clés Binance (chiffrées AES-256 avant appel) ─────────────
async function storeBinanceKeys(telegramId, apiKey, secretKey) {
  try {
    await saveBinanceKeys(telegramId, apiKey, secretKey);
    logger.info(`[user.service] Clés Binance enregistrées pour ${telegramId}`);
    return true;
  } catch (err) {
    logger.error(`[user.service] storeBinanceKeys: ${err.message}`);
    return false;
  }
}

// ─── Activer / désactiver le trading ─────────────────────────────────────────
async function setTradingEnabled(telegramId, enabled) {
  try {
    await updateUser(telegramId, { tradingEnabled: enabled });
    logger.info(`[user.service] Trading ${enabled ? 'activé' : 'désactivé'} pour ${telegramId}`);
    return true;
  } catch (err) {
    logger.error(`[user.service] setTradingEnabled: ${err.message}`);
    return false;
  }
}

// ─── Mettre à jour la configuration trading ───────────────────────────────────
async function updateTradingConfig(telegramId, config) {
  try {
    return await updateUserTradingConfig(telegramId, config);
  } catch (err) {
    logger.error(`[user.service] updateTradingConfig: ${err.message}`);
    return null;
  }
}

// ─── Mettre à jour le plan utilisateur ────────────────────────────────────────
async function updatePlan(telegramId, plan) {
  const validPlans = ['gratuit', 'standard', 'vip', 'haute_gamme'];
  if (!validPlans.includes(plan)) {
    logger.warn(`[user.service] Plan invalide : ${plan}`);
    return null;
  }
  try {
    return await updateUser(telegramId, { plan });
  } catch (err) {
    logger.error(`[user.service] updatePlan: ${err.message}`);
    return null;
  }
}

// ─── Bloquer / débloquer un utilisateur ───────────────────────────────────────
async function setUserBlocked(telegramId, blocked) {
  try {
    await updateUser(telegramId, {
      isBlocked:      blocked,
      tradingEnabled: blocked ? false : undefined,
    });
    logger.info(`[user.service] Utilisateur ${telegramId} ${blocked ? 'bloqué' : 'débloqué'}`);
    return true;
  } catch (err) {
    logger.error(`[user.service] setUserBlocked: ${err.message}`);
    return false;
  }
}

// ─── Récupérer les stats d'un utilisateur ─────────────────────────────────────
async function fetchUserStats(telegramId) {
  try {
    return await getUserStats(telegramId);
  } catch (err) {
    logger.error(`[user.service] fetchUserStats: ${err.message}`);
    return null;
  }
}

// ─── Vérifier si les clés Binance sont configurées ───────────────────────────
async function hasBinanceKeys(telegramId) {
  try {
    const user = await getUser(telegramId);
    return !!(user && user.binanceApiKey && user.binanceSecretKey);
  } catch (err) {
    logger.error(`[user.service] hasBinanceKeys: ${err.message}`);
    return false;
  }
}

// ─── Récupérer le taux de commission selon le plan ────────────────────────────
function getCommissionRate(plan) {
  const rates = {
    gratuit:     0.07,
    standard:    0.04,
    vip:         0.01,
    haute_gamme: 0.00,
  };
  return rates[plan] ?? 0.07;
}

module.exports = {
  getOrCreateUser,
  fetchUser,
  updateProfile,
  storeBinanceKeys,
  setTradingEnabled,
  updateTradingConfig,
  updatePlan,
  setUserBlocked,
  fetchUserStats,
  hasBinanceKeys,
  getCommissionRate,
};