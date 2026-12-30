'use strict';

const cron = require('node-cron');
const logger = require('../utils/logger');
const db = require('../storage/database');

let jobs = [];
let failures = 0;
let alerted = false;

function notifyAdmin(bot, text) {
  const adminId = process.env.ADMIN_TELEGRAM_ID;
  if (!bot || !adminId) return;
  bot.telegram.sendMessage(adminId, text).catch((e) => logger.warn(`[Scheduler] alerte non envoyée : ${e.message}`));
}

function initScheduler(bot) {
  // Surveillance de la base toutes les 5 minutes (alerte fondateur)
  jobs.push(cron.schedule('*/5 * * * *', async () => {
    const ok = await db.connectDatabase().catch(() => false);
    if (ok) {
      if (alerted) notifyAdmin(bot, '✅ Base de données de nouveau disponible.');
      failures = 0; alerted = false;
      return;
    }
    failures += 1;
    if (failures >= 2 && !alerted) {
      alerted = true;
      notifyAdmin(bot, '🚨 Base de données indisponible. Le bot refuse toute nouvelle action tant que la panne dure.');
    }
  }));

  // Nettoyage des journaux (quota gratuit) chaque nuit
  jobs.push(cron.schedule('0 3 * * *', async () => {
    try {
      const { data, error } = await db.getClient().rpc('purge_old_logs', { p_days: 30 });
      if (error) throw error;
      logger.info(`[Scheduler] Journaux purgés : ${JSON.stringify(data)}`);
    } catch (e) {
      logger.error(`[Scheduler] purge : ${e.message}`);
    }
  }, { timezone: 'UTC' }));

  logger.info(`[Scheduler] ${jobs.length} tâches programmées`);
}

function stopScheduler() {
  jobs.forEach((j) => { try { j.stop(); } catch (_) { /* ignoré */ } });
  jobs = [];
}

module.exports = { initScheduler, stopScheduler };