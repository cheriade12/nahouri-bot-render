'use strict';

// src/services/alert.service.js
// Nahouri Bot v6.0 — Alertes marché gratuites (sans clés Binance requis)
// Fonctionnalité 3 : alertes prix + RSI pour TOUS les utilisateurs

const { db }    = require('../storage/database');
const logger    = require('../utils/logger');

const COLLECTION_ALERTS = 'price_alerts';

// ─── Créer une alerte prix ────────────────────────────────────────────────────
async function createAlert(telegramId, { symbol, targetPrice, condition }) {
  try {
    // condition : 'above' (prix monte au-dessus) ou 'below' (prix descend en-dessous)
    await db.collection(COLLECTION_ALERTS).add({
      telegramId:  String(telegramId),
      symbol,
      targetPrice: parseFloat(targetPrice),
      condition,   // 'above' | 'below'
      triggered:   false,
      createdAt:   new Date().toISOString(),
    });
    logger.info(`[Alert] Alerte créée | User=${telegramId} | ${symbol} ${condition} ${targetPrice}`);
    return true;
  } catch (err) {
    logger.error(`[Alert] createAlert: ${err.message}`);
    return false;
  }
}

// ─── Lister les alertes d'un utilisateur ─────────────────────────────────────
async function getUserAlerts(telegramId) {
  try {
    const snap = await db.collection(COLLECTION_ALERTS)
      .where('telegramId', '==', String(telegramId))
      .where('triggered', '==', false)
      .get();
    return snap.docs.map(d => ({ id: d.id, ...d.data() }));
  } catch (err) {
    logger.error(`[Alert] getUserAlerts: ${err.message}`);
    return [];
  }
}

// ─── Supprimer une alerte ─────────────────────────────────────────────────────
async function deleteAlert(alertId) {
  try {
    await db.collection(COLLECTION_ALERTS).doc(alertId).delete();
    return true;
  } catch (err) {
    logger.error(`[Alert] deleteAlert: ${err.message}`);
    return false;
  }
}

// ─── Vérifier toutes les alertes actives (appelé par le scheduler) ────────────
async function checkAllAlerts(bot) {
  try {
    const snap = await db.collection(COLLECTION_ALERTS)
      .where('triggered', '==', false)
      .get();
    if (snap.empty) return;

    const { getCurrentPrice } = require('./market.service');
    const priceCache = {};

    for (const doc of snap.docs) {
      const alert = doc.data();
      try {
        // Cache des prix pour éviter les appels redondants
        if (!priceCache[alert.symbol]) {
          const data = await getCurrentPrice(alert.symbol);
          priceCache[alert.symbol] = data?.price || null;
        }
        const currentPrice = priceCache[alert.symbol];
        if (!currentPrice) continue;

        const triggered =
          (alert.condition === 'above' && currentPrice >= alert.targetPrice) ||
          (alert.condition === 'below' && currentPrice <= alert.targetPrice);

        if (triggered) {
          // Marquer comme déclenchée
          await db.collection(COLLECTION_ALERTS).doc(doc.id).update({ triggered: true });

          // Notifier l'utilisateur
          if (bot) {
            const emoji = alert.condition === 'above' ? '🔴' : '🟢';
            await bot.telegram.sendMessage(alert.telegramId,
              `${emoji} *Alerte Prix !*\n\n` +
              `*${alert.symbol}* a atteint *${currentPrice.toFixed(2)} USDT*\n\n` +
              `Ton alerte : ${alert.condition === 'above' ? 'au-dessus de' : 'en-dessous de'} *${alert.targetPrice} USDT*\n\n` +
              `_Cette alerte a ete supprimee automatiquement._`,
              { parse_mode: 'Markdown' }
            );
          }
          logger.info(`[Alert] Declenchee | User=${alert.telegramId} | ${alert.symbol} @ ${currentPrice}`);
        }
      } catch (err) {
        logger.error(`[Alert] Vérification alerte ${doc.id}: ${err.message}`);
      }
    }
  } catch (err) {
    logger.error(`[Alert] checkAllAlerts: ${err.message}`);
  }
}

module.exports = { createAlert, getUserAlerts, deleteAlert, checkAllAlerts };
