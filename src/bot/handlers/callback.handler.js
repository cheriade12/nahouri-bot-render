'use strict';

const logger = require('../../utils/logger');
const db = require('../../storage/database');
const { show, kb, mainMenu, backMenu, MENU_BTN, HELP } = require('../ui');
const { isSuspendedCallback, isLockedTradingCallback } = require('../guards');

const SOON = '🔧 *Service en cours de reconstruction*\n\nCette fonction est indisponible pour le moment (sécurité et conformité). Elle reviendra quand elle sera fiable et vérifiée.';
const LOCKED = "🔒 *Trading réel verrouillé*\n\nPendant la mise à niveau sécurité, le trading réel est désactivé. Aucun ordre n'est envoyé à Binance.\n\n🧪 Tu peux tester avec la *Démo* (argent virtuel).";
const SETTINGS_EXACT = new Set(['settings', 'add_api', 'connect_binance_start', 'guide_binance_api', 'remove_api', 'confirm_remove_api', 'language']);
const PLANS_EXACT = new Set(['plans', 'subscription', 'plan_advice', 'commissions', 'commission_history', 'check_payment', 'confirm_upgrade', 'pay_crypto', 'check_crypto_payment', 'cancel_upgrade']);
const DEMO_MAP = {
  demo_activate: 'demoCommand', demo_start: 'handleDemoStart', demo_stats: 'handleDemoStats',
  demo_trade: 'handleDemoTrade', demo_stop: 'handleDemoStop', demo_restart: 'handleDemoRestart', demo_example: 'handleDemoExample',
};

async function guarded(ctx, label, fn) {
  try { return await fn(); }
  catch (e) {
    logger.error(`[CB] ${label} : ${e.message}`);
    return show(ctx, '⚠️ Cette fonction est en cours de remise à niveau. Réessaie plus tard.', backMenu());
  }
}

async function handleCallback(ctx) {
  const data = (ctx.callbackQuery && ctx.callbackQuery.data) || '';
  ctx.answerCbQuery().catch(() => {});
  if (!data) return;
  try {
    if (data === 'main_menu' || data === 'refresh' || data === 'outils') return await show(ctx, '🏠 *Menu principal*', mainMenu());
    if (data === 'help' || data === 'faq') return await show(ctx, HELP, backMenu());

    if (data === 'dashboard' || data.startsWith('dashboard_')) return await require('../commands/dashboard').handleDashboardCallback(ctx);
    if (data === 'portfolio' || data.startsWith('portfolio_')) return await require('../commands/portfolio').handlePortfolioCallback(ctx);

    if (isSuspendedCallback(data)) return await show(ctx, SOON, backMenu());
    if (data === 'trading_status') return await require('../commands/trading').tradingCommand(ctx);

    if (data === 'stop_trading' || data === 'confirm_stop') {
      await db.updateUser(String(ctx.from.id), { tradingEnabled: false, tradingActive: false });
      return await show(ctx, '⏹ *Trading arrêté.*\n\nAucun nouvel ordre ne sera créé.', backMenu());
    }
    if (isLockedTradingCallback(data)) {
      return await show(ctx, LOCKED, kb([[{ text: '🧪 Démo', callback_data: 'demo_activate' }], MENU_BTN]));
    }

    if (SETTINGS_EXACT.has(data) || data.startsWith('settings_') || data.startsWith('set_lang_')) {
      return await require('../commands/settings').handleSettingsCallback(ctx);
    }
    if (PLANS_EXACT.has(data) || data.startsWith('upgrade_') || data.startsWith('plan_') || data.startsWith('pay_crypto_')) {
      return await require('../commands/plans').plansCommand(ctx);
    }
    if (data === 'affiliate' || data.startsWith('affiliate_') || data === 'referral') {
      return await require('../commands/affiliate').affiliateCommand(ctx);
    }

    if (data.startsWith('demo_')) {
      return await guarded(ctx, 'démo', async () => {
        const demo = require('../commands/demo');
        const fn = demo[DEMO_MAP[data] || 'handleDemoTrade'];
        if (typeof fn !== 'function') throw new Error('gestionnaire démo introuvable');
        return fn(ctx);
      });
    }
    if (data === 'signals' || data.startsWith('signals_')) {
      return await guarded(ctx, 'signaux', async () => require('../commands/signals').handleSignalCallback(ctx));
    }

    logger.warn(`[CB] action inconnue : ${data}`);
    return await show(ctx, '⚠️ Action non reconnue.', backMenu());
  } catch (e) {
    logger.error(`[CB] ${data} : ${e.message}`);
    await ctx.reply('⚠️ Une erreur est survenue. Réessaie plus tard.').catch(() => {});
  }
}

function registerCallbackHandler(bot) {
  bot.on('callback_query', handleCallback);
}

module.exports = { handleCallback, registerCallbackHandler };