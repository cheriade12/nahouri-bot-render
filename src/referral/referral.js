'use strict';

// src/referral/referral.js — Nahouri Bot v7.0
// Parrainage v1 (3 filleuls = 1 mois Standard) + compatible affiliation v7.0

const { db }     = require('../storage/database');
const logger     = require('../utils/logger');
const { getUserLang } = require('../utils/i18n');

const COLLECTION_REFERRALS = 'referrals';
const COLLECTION_USERS     = 'users';

// ─── Générer le lien de parrainage ────────────────────────────────────────────
function getReferralLink(telegramId) {
  // BOT_USERNAME doit être configuré sur Render
  const botUsername = process.env.BOT_USERNAME || 'NahouriBot';
  return `https://t.me/${botUsername}?start=ref_${telegramId}`;
}

// ─── Enregistrer un nouveau filleul ───────────────────────────────────────────
async function registerReferral(newUserId, referrerId) {
  try {
    if (String(newUserId) === String(referrerId)) return; // Pas d'auto-parrainage

    const userDoc = await db.collection(COLLECTION_USERS).doc(String(newUserId)).get();
    if (userDoc.exists && userDoc.data().referredBy) return; // Déjà parrainé

    await db.collection(COLLECTION_USERS).doc(String(newUserId)).update({
      referredBy: String(referrerId),
      updatedAt:  Date.now(),
    });

    const referralRef = db.collection(COLLECTION_REFERRALS).doc(String(referrerId));
    const referralDoc = await referralRef.get();

    if (referralDoc.exists) {
      const existing = referralDoc.data().referrals || [];
      if (!existing.includes(String(newUserId))) {
        await referralRef.update({
          referrals:  [...existing, String(newUserId)],
          totalCount: (referralDoc.data().totalCount || 0) + 1,
          updatedAt:  Date.now(),
        });
      }
    } else {
      await referralRef.set({
        referrerId:    String(referrerId),
        referrals:     [String(newUserId)],
        totalCount:    1,
        activeCount:   0,
        rewardClaimed: false,
        createdAt:     new Date().toISOString(),
        updatedAt:     Date.now(),
      });
    }

    logger.info(`[Referral] Filleul enregistré | Parrain=${referrerId} | Filleul=${newUserId}`);

    // Enregistrer aussi dans referrals_v2 pour le système d'affiliation v7.0
    try {
      const { saveReferral, updateAffiliateStats } = require('../storage/database');
      await saveReferral(referrerId, newUserId, 1);

      // Vérifier si le parrain a lui-même un parrain (niveau 2)
      const referrerDoc = await db.collection(COLLECTION_USERS).doc(String(referrerId)).get();
      if (referrerDoc.exists && referrerDoc.data().referredBy) {
        const grandReferrerId = referrerDoc.data().referredBy;
        await saveReferral(grandReferrerId, newUserId, 2);
        await updateAffiliateStats(grandReferrerId, { level2Count: 1 });
      }

      await updateAffiliateStats(referrerId, { level1Count: 1 });
    } catch (err) {
      logger.warn(`[Referral] saveReferral v7.0: ${err.message}`);
    }

    await notifyReferrer(referrerId, newUserId);
    await checkAndRewardReferrer(referrerId);

  } catch (err) {
    logger.error(`[Referral] registerReferral: ${err.message}`);
  }
}

// ─── Compter les filleuls actifs (avec Binance connecté) ─────────────────────
async function countActiveReferrals(referrerId) {
  try {
    const referralDoc = await db.collection(COLLECTION_REFERRALS).doc(String(referrerId)).get();
    if (!referralDoc.exists) return 0;

    const referrals = referralDoc.data().referrals || [];
    let activeCount = 0;

    for (const userId of referrals) {
      const userDoc = await db.collection(COLLECTION_USERS).doc(userId).get();
      if (userDoc.exists && userDoc.data().binanceApiKey) activeCount++;
    }

    await db.collection(COLLECTION_REFERRALS).doc(String(referrerId)).update({ activeCount, updatedAt: Date.now() });
    return activeCount;
  } catch (err) {
    logger.error(`[Referral] countActiveReferrals: ${err.message}`);
    return 0;
  }
}

// ─── Vérifier et attribuer la récompense (3 filleuls actifs) ─────────────────
async function checkAndRewardReferrer(referrerId) {
  try {
    const referralDoc = await db.collection(COLLECTION_REFERRALS).doc(String(referrerId)).get();
    if (!referralDoc.exists) return;

    const data = referralDoc.data();
    if (data.rewardClaimed) return;

    const activeCount = await countActiveReferrals(referrerId);
    if (activeCount < 3) return;

    const expiry = new Date();
    expiry.setMonth(expiry.getMonth() + 1);

    await db.collection(COLLECTION_USERS).doc(String(referrerId)).update({
      plan:            'standard',
      planActivatedAt: new Date().toISOString(),
      planExpiresAt:   expiry.toISOString(),
      planSource:      'referral_reward',
      updatedAt:       Date.now(),
    });

    await db.collection(COLLECTION_REFERRALS).doc(String(referrerId)).update({
      rewardClaimed:   true,
      rewardClaimedAt: new Date().toISOString(),
      updatedAt:       Date.now(),
    });

    await notifyReward(referrerId);
    logger.info(`[Referral] Récompense attribuée | Parrain=${referrerId} | Actifs=${activeCount}`);

  } catch (err) {
    logger.error(`[Referral] checkAndRewardReferrer: ${err.message}`);
  }
}

// ─── Calculer et attribuer commission affiliation v7.0 ────────────────────────
async function distributeAffiliateCommission(userId, commissionAmount) {
  try {
    const userDoc = await db.collection(COLLECTION_USERS).doc(String(userId)).get();
    if (!userDoc.exists) return;

    const referrerId = userDoc.data().referredBy;
    if (!referrerId) return;

    const level1Rate = parseFloat(process.env.AFFILIATE_LEVEL1_RATE) || 0.10;
    const level2Rate = parseFloat(process.env.AFFILIATE_LEVEL2_RATE) || 0.05;

    // Niveau 1
    const level1Reward = parseFloat((commissionAmount * level1Rate).toFixed(4));
    if (level1Reward > 0) {
      await db.collection('affiliate_stats').doc(String(referrerId)).set({
        pendingPayout: (await getAffiliatePending(referrerId)) + level1Reward,
        totalEarned:   (await getAffiliateTotal(referrerId)) + level1Reward,
        updatedAt:     Date.now(),
      }, { merge: true });

      await db.collection('referrals_v2').add({
        referrerId:        String(referrerId),
        referredId:        String(userId),
        level:             1,
        commissionEarned:  level1Reward,
        sourceCommission:  commissionAmount,
        createdAt:         Date.now(),
      });

      logger.info(`[Referral] Commission niveau 1 | Parrain=${referrerId} | Gain=${level1Reward} USDT`);

      // Notifier le parrain de niveau 1
      await notifyAffiliateCommission(referrerId, level1Reward, 1, userId);
    }

    // Niveau 2 — grand-parrain
    const referrerDoc = await db.collection(COLLECTION_USERS).doc(String(referrerId)).get();
    if (referrerDoc.exists && referrerDoc.data().referredBy) {
      const grandReferrerId = referrerDoc.data().referredBy;
      const level2Reward    = parseFloat((commissionAmount * level2Rate).toFixed(4));

      if (level2Reward > 0) {
        await db.collection('affiliate_stats').doc(String(grandReferrerId)).set({
          pendingPayout: (await getAffiliatePending(grandReferrerId)) + level2Reward,
          totalEarned:   (await getAffiliateTotal(grandReferrerId)) + level2Reward,
          updatedAt:     Date.now(),
        }, { merge: true });

        await db.collection('referrals_v2').add({
          referrerId:        String(grandReferrerId),
          referredId:        String(userId),
          level:             2,
          commissionEarned:  level2Reward,
          sourceCommission:  commissionAmount,
          createdAt:         Date.now(),
        });

        logger.info(`[Referral] Commission niveau 2 | Grand-parrain=${grandReferrerId} | Gain=${level2Reward} USDT`);
        await notifyAffiliateCommission(grandReferrerId, level2Reward, 2, userId);
      }
    }

  } catch (err) {
    logger.error(`[Referral] distributeAffiliateCommission: ${err.message}`);
  }
}

// ─── Helpers stats affiliation ────────────────────────────────────────────────
async function getAffiliatePending(telegramId) {
  try {
    const doc = await db.collection('affiliate_stats').doc(String(telegramId)).get();
    return doc.exists ? (doc.data().pendingPayout || 0) : 0;
  } catch (_) { return 0; }
}

async function getAffiliateTotal(telegramId) {
  try {
    const doc = await db.collection('affiliate_stats').doc(String(telegramId)).get();
    return doc.exists ? (doc.data().totalEarned || 0) : 0;
  } catch (_) { return 0; }
}

// ─── Obtenir les stats de parrainage ─────────────────────────────────────────
async function getReferralStats(telegramId) {
  try {
    const referralDoc = await db.collection(COLLECTION_REFERRALS).doc(String(telegramId)).get();
    if (!referralDoc.exists) return { totalCount: 0, activeCount: 0, rewardClaimed: false };
    return referralDoc.data();
  } catch (err) {
    logger.error(`[Referral] getReferralStats: ${err.message}`);
    return { totalCount: 0, activeCount: 0, rewardClaimed: false };
  }
}

// ─── Notifications ────────────────────────────────────────────────────────────
async function notifyReferrer(referrerId, newUserId) {
  try {
    const { getTelegramBot } = require('../bot/bot');
    const bot = getTelegramBot();
    if (!bot) return;

    const userDoc  = await db.collection(COLLECTION_USERS).doc(String(referrerId)).get();
    const lang     = userDoc.exists ? getUserLang(userDoc.data()) : 'fr';
    const stats    = await getReferralStats(referrerId);
    const active   = stats.activeCount || 0;
    const remaining = Math.max(0, 3 - active);

    await bot.telegram.sendMessage(
      referrerId,
      lang === 'en'
        ? `👥 *New referral!*\n\nSomeone joined via your link.\n\nTotal : *${stats.totalCount || 1}*\nActive (with Binance) : *${active}*\n\n${remaining > 0 ? `*${remaining} more* active referral(s) to unlock 1 month Standard free!` : 'You already claimed your reward!'}`
        : `👥 *Nouveau filleul !*\n\nQuelqu'un a rejoint via ton lien.\n\nTotal : *${stats.totalCount || 1}*\nActifs (avec Binance) : *${active}*\n\n${remaining > 0 ? `Encore *${remaining} filleul(s) actif(s)* pour débloquer 1 mois Standard gratuit !` : 'Tu as déjà débloqué ta récompense !'}`,
      { parse_mode: 'Markdown' }
    );
  } catch (err) {
    logger.warn(`[Referral] notifyReferrer: ${err.message}`);
  }
}

async function notifyReward(referrerId) {
  try {
    const { getTelegramBot } = require('../bot/bot');
    const bot = getTelegramBot();
    if (!bot) return;

    const userDoc = await db.collection(COLLECTION_USERS).doc(String(referrerId)).get();
    const lang    = userDoc.exists ? getUserLang(userDoc.data()) : 'fr';

    await bot.telegram.sendMessage(
      referrerId,
      lang === 'en'
        ? `🎉 *Congratulations!*\n\nYou referred 3 active users!\n\n*Reward : 1 month Standard FREE activated!*\nCommission reduced to *4%* for 30 days.\n\nKeep sharing your link!`
        : `🎉 *Félicitations !*\n\nTu as parrainé 3 utilisateurs actifs !\n\n*Récompense : 1 mois Standard GRATUIT activé !*\nCommission réduite à *4%* pendant 30 jours.\n\nContinue à partager ton lien !`,
      { parse_mode: 'Markdown' }
    );
  } catch (err) {
    logger.warn(`[Referral] notifyReward: ${err.message}`);
  }
}

async function notifyAffiliateCommission(telegramId, amount, level, sourceUserId) {
  try {
    const { getTelegramBot } = require('../bot/bot');
    const bot = getTelegramBot();
    if (!bot) return;

    const userDoc = await db.collection(COLLECTION_USERS).doc(String(telegramId)).get();
    const lang    = userDoc.exists ? getUserLang(userDoc.data()) : 'fr';
    const key     = `affiliate_commission_level${level}`;
    const { t }   = require('../utils/i18n');

    await bot.telegram.sendMessage(
      telegramId,
      t(key, lang, { username: sourceUserId, amount: amount.toFixed(4), reward: amount.toFixed(4) }),
      { parse_mode: 'Markdown' }
    );
  } catch (err) {
    logger.warn(`[Referral] notifyAffiliateCommission: ${err.message}`);
  }
}

module.exports = {
  getReferralLink,
  registerReferral,
  countActiveReferrals,
  checkAndRewardReferrer,
  getReferralStats,
  distributeAffiliateCommission,
};