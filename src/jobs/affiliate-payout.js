'use strict';

/**
 * src/jobs/affiliate-payout.js — Nahouri Bot v7.0
 * Paiement automatique des commissions d'affiliation — chaque samedi 10:00 UTC
 * Min payout : 10 USDT
 */

const logger = require('../utils/logger');
const db     = require('../storage/database');

const MIN_PAYOUT = parseFloat(process.env.AFFILIATE_MIN_PAYOUT) || 10;

// ─── Payer les affiliés éligibles ────────────────────────────────────────────
async function processAffiliatePayout(bot) {
  logger.info('[AffiliatePayout] ▶️ Traitement des paiements affiliés');

  try {
    const snap = await db.db.collection('affiliate_stats')
      .where('pendingPayout', '>=', MIN_PAYOUT)
      .get();

    if (snap.empty) {
      logger.info('[AffiliatePayout] Aucun affilié éligible cette semaine');
      return;
    }

    let totalPaid = 0;
    let paidCount = 0;

    for (const doc of snap.docs) {
      const stats  = doc.data();
      const userId = doc.id;
      const amount = parseFloat(stats.pendingPayout || 0);

      if (amount < MIN_PAYOUT) continue;

      try {
        // Enregistrer le paiement
        await db.db.collection('affiliate_payments').add({
          userId,
          amount,
          date:      Date.now(),
          status:    'pending_transfer',
          week:      _currentWeek(),
          createdAt: Date.now(),
          updatedAt: Date.now(),
        });

        // Réinitialiser le solde en attente
        await doc.ref.update({
          pendingPayout: 0,
          lastPayout:    amount,
          lastPayoutAt:  Date.now(),
          updatedAt:     Date.now(),
        });

        totalPaid += amount;
        paidCount++;

        // Notifier l'affilié
        if (bot) {
          try {
            const userDoc = await db.db.collection('users').doc(String(userId)).get().catch(() => null);
            const lang    = userDoc?.exists ? (userDoc.data().language === 'en' ? 'en' : 'fr') : 'fr';
            await bot.telegram.sendMessage(
              userId,
              lang === 'en'
                ? `💸 *Affiliate payout initiated!*\n\n` +
                  `💰 Amount : *${amount.toFixed(2)} USDT*\n\n` +
                  `Your commission will be transferred to your USDT TRC20 address within 24h.\n\n` +
                  `_Contact WhatsApp if not received : +226 74512280_`
                : `💸 *Paiement affiliation initié !*\n\n` +
                  `💰 Montant : *${amount.toFixed(2)} USDT*\n\n` +
                  `Votre commission sera transférée sur votre adresse USDT TRC20 sous 24h.\n\n` +
                  `_Contactez WhatsApp si non reçu : +226 74512280_`,
              { parse_mode: 'Markdown' }
            );
            await new Promise(r => setTimeout(r, 50));
          } catch (notifErr) {
            logger.warn(`[AffiliatePayout] Notif ${userId}: ${notifErr.message}`);
          }
        }

        logger.info(`[AffiliatePayout] Paiement initié | User=${userId} | Montant=${amount.toFixed(2)} USDT`);

      } catch (userErr) {
        logger.warn(`[AffiliatePayout] Erreur user ${userId}: ${userErr.message}`);
      }
    }

    // Notifier l'admin
    if (bot && paidCount > 0) {
      try {
        const adminId = process.env.ADMIN_TELEGRAM_ID;
        if (adminId) {
          await bot.telegram.sendMessage(
            adminId,
            `💸 *Paiements affiliés — ${_currentWeek()}*\n\n` +
            `${paidCount} affilié(s) payé(s)\n` +
            `Total : *${totalPaid.toFixed(2)} USDT*\n\n` +
            `_Transférez manuellement via votre wallet USDT._`,
            { parse_mode: 'Markdown' }
          );
        }
      } catch (_) {}
    }

    logger.info(`[AffiliatePayout] ✅ ${paidCount} paiements | Total=${totalPaid.toFixed(2)} USDT`);

  } catch (err) {
    logger.error(`[AffiliatePayout] processAffiliatePayout: ${err.message}`);
  }
}

// ─── Helper semaine ───────────────────────────────────────────────────────────
function _currentWeek() {
  const now  = new Date();
  const year = now.getFullYear();
  const jan1 = new Date(year, 0, 1);
  const week = Math.ceil(((now - jan1) / 86400000 + jan1.getDay() + 1) / 7);
  return `${year}-W${String(week).padStart(2, '0')}`;
}

// ─── Initialiser le job (appelé depuis scheduler.js) ─────────────────────────
function initAffiliatePayout(bot) {
  // Vérifier toutes les 5 minutes si c'est samedi 10h UTC
  setInterval(async () => {
    const now = new Date();
    // Samedi = 6, heure UTC 10:00–10:09
    if (now.getUTCDay() === 6 && now.getUTCHours() === 10 && now.getUTCMinutes() < 10) {
      await processAffiliatePayout(bot);
    }
  }, 5 * 60 * 1000);

  logger.info('[AffiliatePayout] ✅ Job paiement affiliés initialisé (chaque samedi 10:00 UTC)');
}

module.exports = {
  initAffiliatePayout,
  processAffiliatePayout,
};