'use strict';

const { Telegraf } = require('telegraf');
const logger = require('../utils/logger');
const db = require('../storage/database');
const { show, mainMenu, backMenu, HELP } = require('./ui');
const { registerOnboardingHandlers } = require('./handlers/onboarding.handler');
const { registerCallbackHandler } = require('./handlers/callback.handler');
const { registerMessageHandler } = require('./handlers/message.handler');
const payments = require('./payments');
const admin = require('./commands/admin');
const { handleAdminCallback } = admin;

let bot = null;
const getTelegramBot = () => bot;

const SUSPENDED_COMMANDS = ['withdraw', 'retrait', 'fiat', 'copy', 'pool', 'insurance', 'volatility', 'signals_premium', 'pro_api', 'enterprise', 'tournament', 'avis', 'backtest'];
const COMMANDS = [
  { command: 'menu', description: 'Menu principal' },
  { command: 'robot', description: 'Mon robot (simulation)' },
  { command: 'signals', description: 'Signaux' },
  { command: 'dashboard', description: 'Tableau de bord' },
  { command: 'portfolio', description: 'Portefeuille' },
  { command: 'plans', description: 'Plans' },
  { command: 'settings', description: 'Paramètres' },
  { command: 'affiliate', description: 'Parrainage' },
  { command: 'paysupport', description: 'Aide paiement' },
  { command: 'help', description: 'Aide' },
];

const hits = new Map();
function limited(id) {
  const now = Date.now();
  const arr = (hits.get(id) || []).filter((t) => now - t < 10000);
  arr.push(now);
  hits.set(id, arr);
  return arr.length > 20;
}
setInterval(() => hits.clear(), 60000).unref();

const clean = (s) => String(s || '').replace(/[\u0000-\u001f]/g, '').slice(0, 64) || null;
const safe = (name, fn) => async (ctx) => {
  try { await fn(ctx); }
  catch (e) { logger.error(`[cmd:${name}] ${e.message}`); await ctx.reply('⚠️ Une erreur est survenue. Réessaie plus tard.').catch(() => {}); }
};

async function startBot() {
  const token = process.env.TELEGRAM_BOT_TOKEN || process.env.BOT_TOKEN;
  if (!token) throw new Error('TELEGRAM_BOT_TOKEN manquant');
  bot = new Telegraf(token, { handlerTimeout: 120000 });

  // Paiements avant la garde : une confirmation de paiement ne doit jamais être filtrée.
  payments.register(bot);

  bot.use(async (ctx, next) => {
    if (!ctx.from || ctx.from.is_bot || !ctx.chat || ctx.chat.type !== 'private') return;
    const id = String(ctx.from.id);
    if (limited(id)) return;
    let user = await db.getUser(id, { includeSecrets: false });
    if (!user) {
      user = await db.createUser(id, {
        username: clean(ctx.from.username), firstName: clean(ctx.from.first_name), lastName: clean(ctx.from.last_name),
      });
    }
    if (!user) {
      await ctx.reply('⚠️ Service momentanément indisponible. Réessaie dans un instant.').catch(() => {});
      return;
    }
    if (user.isBlocked) { await ctx.reply('🚫 Accès suspendu. Contacte le support.').catch(() => {}); return; }
    ctx.state.user = user;
    const last = Number(user.lastActive);
    if (!last || Date.now() - last > 600000) db.updateUser(id, { lastActive: Date.now() }).catch(() => {});
    return next();
  });

  registerOnboardingHandlers(bot);
  bot.action(/^admin_/, async (ctx) => {
    try { await handleAdminCallback(ctx); }
    catch (e) { logger.error(`[Admin] ${e.message}`); await ctx.reply('⚠️ Erreur admin.').catch(() => {}); }
  });
  bot.action(/^rb_/, safe('robot', (ctx) => require('./commands/robot').handle(ctx)));

  bot.command('robot', safe('robot', (ctx) => require('./commands/robot').menu(ctx)));
  bot.command('menu', safe('menu', (ctx) => show(ctx, '🏠 *Menu principal*', mainMenu())));
  bot.command(['help', 'aide'], safe('help', (ctx) => show(ctx, HELP, backMenu())));
  bot.command('dashboard', safe('dashboard', (ctx) => require('./commands/dashboard').dashboardCommand(ctx)));
  bot.command('portfolio', safe('portfolio', (ctx) => require('./commands/portfolio').portfolioCommand(ctx)));
  bot.command('trading', safe('trading', (ctx) => require('./commands/trading').tradingCommand(ctx)));
  bot.command('settings', safe('settings', (ctx) => require('./commands/settings').settingsCommand(ctx)));
  bot.command(['plans', 'abonnement'], safe('plans', (ctx) => require('./commands/plans').plansCommand(ctx)));
  bot.command('affiliate', safe('affiliate', (ctx) => require('./commands/affiliate').affiliateCommand(ctx)));
  bot.command('demo', safe('demo', (ctx) => require('./commands/demo').demoCommand(ctx)));
  bot.command('signals', safe('signals', (ctx) => require('./commands/signals').signalsCommand(ctx)));
  bot.command(['cancel', 'annuler'], safe('cancel', async (ctx) => {
    await db.updateUser(String(ctx.from.id), { state: null, tempApiKey: null });
    await ctx.reply('✅ Annulé.');
  }));
  bot.command(SUSPENDED_COMMANDS, safe('suspendu', (ctx) => ctx.reply('🔧 Service en cours de reconstruction : indisponible pour le moment.')));
  bot.command('admin', safe('admin', admin.adminCommand));
  bot.command('admin_block', safe('admin_block', (ctx) => admin.blockCommand(ctx, true)));
  bot.command('admin_unblock', safe('admin_unblock', (ctx) => admin.blockCommand(ctx, false)));
  bot.command('admin_broadcast', safe('admin_broadcast', admin.broadcastCommand));

  registerCallbackHandler(bot);
  registerMessageHandler(bot);

  bot.catch((err) => logger.error(`[Bot] erreur non gérée : ${err.message}`));

  const me = await bot.telegram.getMe();
  try { require('../server').setBot(bot); } catch (e) { logger.warn(`[Bot] setBot : ${e.message}`); }
  await bot.telegram.setMyCommands(COMMANDS).catch((e) => logger.warn(`[Bot] setMyCommands : ${e.message}`));
  require('../robot/billing').start();

  bot.launch({ dropPendingUpdates: false, allowedUpdates: ['message', 'callback_query', 'pre_checkout_query'] })
    .catch((e) => { logger.error(`[Bot] arrêt : ${e.message}`); process.exit(1); });
  logger.info(`🚀 Bot @${me.username} démarré (trading réel verrouillé)`);
  return bot;
}

function stopBot(reason = 'SIGTERM') {
  try { if (bot) bot.stop(reason); } catch (_) { /* déjà arrêté */ }
}

module.exports = { startBot, stopBot, getTelegramBot };