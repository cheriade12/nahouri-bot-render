'use strict';

require('dotenv').config();
const logger = require('./utils/logger');

function checkEnv() {
  const missing = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'ENCRYPTION_KEY', 'ADMIN_TELEGRAM_ID'].filter((k) => !process.env[k]);
  if (!process.env.TELEGRAM_BOT_TOKEN && !process.env.BOT_TOKEN) missing.push('TELEGRAM_BOT_TOKEN');
  if (missing.length) return `Variables manquantes : ${missing.join(', ')}`;
  if (!/^[0-9a-fA-F]{64}$/.test(process.env.ENCRYPTION_KEY)) return 'ENCRYPTION_KEY invalide (64 caractères hexadécimaux)';
  if (!/^\d{5,15}$/.test(process.env.ADMIN_TELEGRAM_ID)) return 'ADMIN_TELEGRAM_ID invalide (nombre)';
  return null;
}

let server = null;

async function main() {
  const problem = checkEnv();
  if (problem) { logger.error(`❌ Démarrage refusé : ${problem}`); process.exit(1); }

  const db = require('./storage/database');
  if (!(await db.connectDatabase())) { logger.error('❌ Base de données indisponible : arrêt'); process.exit(1); }

  server = require('./server').startServer();
  const botModule = require('./bot/bot');
  await botModule.startBot();
  require('./jobs/scheduler').initScheduler(botModule.getTelegramBot());
  require('./robot/engine').start(botModule.getTelegramBot());
  logger.info('🎉 Nahouri Bot prêt — trading réel VERROUILLÉ');
}

function shutdown(signal) {
  logger.info(`🛑 Arrêt (${signal})`);
  try { require('./robot/engine').stop(); } catch (_) { /* ignoré */ }
  try { require('./jobs/scheduler').stopScheduler(); } catch (_) { /* ignoré */ }
  try { require('./bot/bot').stopBot(signal); } catch (_) { /* ignoré */ }
  if (server) server.close();
  setTimeout(() => process.exit(0), 500).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('uncaughtException', (e) => { logger.error(`❌ uncaughtException : ${e.message}`); process.exit(1); });
process.on('unhandledRejection', (e) => { logger.error(`❌ unhandledRejection : ${e && e.message ? e.message : e}`); process.exit(1); });

main().catch((e) => { logger.error(`❌ Erreur fatale : ${e.message}`); process.exit(1); });