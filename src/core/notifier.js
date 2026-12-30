// ============================================================
// src/core/notifier.js — Nahouri Bot v5.0
// Notifications Telegram sortantes (toutes directions)
// CommonJS
// ============================================================

'use strict';

const logger = require('../utils/logger');

// ── Import commission pour taux réel par plan ────────────────
let calculateCommission;
try {
  ({ calculateCommission } = require('../monetization/commission')); // ✅ FIX Bug 1
} catch (_) {
  calculateCommission = null;
}

// ─── Instance bot Telegram ────────────────────────────────────
let _bot = null;

/**
 * init(botInstance) — appelé depuis index.js : notifier.init(bot)
 * setBot(botInstance) — alias interne pour compatibilité
 */
function init(botInstance) {
  _bot = botInstance;
  logger.info('[NOTIFIER] Bot Telegram injecté ✅');
}

// Alias pour compatibilité si d'autres modules appellent setBot()
const setBot = init;

// ─── Envoi sécurisé (silencieux si erreur) ────────────────────
async function sendMessage(chatId, text, opts = {}) {
  if (!_bot) {
    logger.warn(`[NOTIFIER] Bot non injecté — message non envoyé à ${chatId}`);
    return false;
  }
  try {
    await _bot.telegram.sendMessage(chatId, text, { parse_mode: 'Markdown', ...opts });
    return true;
  } catch (e) {
    if (e.code === 403 || e.description?.includes('blocked')) {
      logger.debug(`[NOTIFIER] User ${chatId} a bloqué le bot`);
    } else {
      logger.warn(`[NOTIFIER] sendMessage ${chatId}: ${e.message}`);
    }
    return false;
  }
}

// ─── Rapport quotidien 20h ────────────────────────────────────
async function dailyReport(chatId, stats = {}) {
  const {
    totalPnl    = 0,
    totalTrades = 0,
    winTrades   = 0,
    lossTrades  = 0,
    winRate     = '0.0',
    dca         = 0,
    grid        = 0,
    scalping    = 0,
    copy        = 0,
  } = stats;

  const safePnl  = typeof totalPnl === 'number' && !isNaN(totalPnl) ? totalPnl : 0;
  const pnlSign  = safePnl >= 0 ? '+' : '';
  const pnlEmoji = safePnl >= 0 ? '📈' : '📉';

  let msg =
    `📊 *Rapport quotidien — Nahouri Bot*\n` +
    `📅 ${new Date().toLocaleDateString('fr-FR')}\n\n` +
    `${pnlEmoji} *P&L du jour : ${pnlSign}${safePnl.toFixed(2)} USDT*\n\n` +
    `📦 Trades exécutés : ${totalTrades}\n` +
    `✅ Gagnants : ${winTrades}\n` +
    `❌ Perdants : ${lossTrades}\n` +
    `🎯 Taux de réussite : ${winRate}%\n`;

  if (dca > 0 || grid > 0 || scalping > 0 || copy > 0) {
    msg += `\n*Par stratégie :*\n`;
    if (dca      > 0) msg += `• DCA : ${dca} trades\n`;
    if (grid     > 0) msg += `• Grid : ${grid} trades\n`;
    if (scalping > 0) msg += `• Scalping : ${scalping} trades\n`;
    if (copy     > 0) msg += `• Copy : ${copy} trades\n`;
  }

  if (totalTrades === 0) {
    msg +=
      `\n_Aucun trade aujourd'hui._\n` +
      `💡 Vérifiez que le trading est bien activé via 🤖 Trading.`;
  } else if (safePnl > 0) {
    msg += `\n_Bonne journée ! Commission Nahouri : ${(safePnl * 0.03).toFixed(2)} USDT (3%)._`;
  }

  msg += `\n\n_Demain, le bot continue de trader pour vous 24h/24. 🤖_`;

  return sendMessage(chatId, msg);
}

// ─── Alerte trade exécuté ─────────────────────────────────────
async function tradeExecuted(chatId, trade = {}) {
  const { symbol, side, price, quantity, strategy } = trade;
  const sideEmoji = side === 'buy' ? '🟢' : '🔴';
  const sideLabel = side === 'buy' ? 'ACHAT' : 'VENTE';

  const msg =
    `${sideEmoji} *Trade exécuté — ${symbol}*\n\n` +
    `📊 Action : *${sideLabel}*\n` +
    `💵 Prix : ${price} USDT\n` +
    `📦 Quantité : ${quantity}\n` +
    `🤖 Stratégie : ${(strategy || '').toUpperCase()}\n` +
    `🕐 ${new Date().toLocaleTimeString('fr-FR')}`;

  return sendMessage(chatId, msg);
}

// ─── Alerte trade clôturé avec P&L ───────────────────────────
async function tradeClosed(chatId, trade = {}) {
  const { symbol, profit, strategy, entryPrice, closePrice, plan = 'free' } = trade;

  // ✅ FIX Bug 2 — guard NaN/undefined sur profit
  const safeProfit = typeof profit === 'number' && !isNaN(profit) ? profit : 0;
  const pnlSign    = safeProfit >= 0 ? '+' : '';
  const pnlEmoji   = safeProfit >= 0 ? '✅' : '❌';

  // Taux réel par plan
  const COMMISSION_RATES = {
    free:        0.03,
    standard:    0.02,
    vip:         0.01,
    haute_gamme: 0.005,
  };
  const rate      = COMMISSION_RATES[plan] || 0.03;
  const rateLabel = (rate * 100).toFixed(1);

  // Commission via calculateCommission si disponible, sinon calcul local
  let commissionFinal = safeProfit > 0 ? (safeProfit * rate).toFixed(4) : null;
  if (safeProfit > 0 && calculateCommission) {
    try {
      const result = await calculateCommission({ profit: safeProfit, plan });
      if (result && result.amount != null) {
        commissionFinal = result.amount.toFixed(4);
      }
    } catch (_) {}
  }

  let msg =
    `${pnlEmoji} *Trade clôturé — ${symbol}*\n\n` +
    `💰 P&L : *${pnlSign}${safeProfit.toFixed(2)} USDT*\n` +
    `📊 Entrée : ${entryPrice} → Sortie : ${closePrice}\n` +
    `🤖 Stratégie : ${(strategy || '').toUpperCase()}\n`;

  if (safeProfit > 0 && commissionFinal !== null) {
    msg += `💸 Commission : ${commissionFinal} USDT (${rateLabel}%)\n`;
  }

  msg += `🕐 ${new Date().toLocaleTimeString('fr-FR')}`;

  return sendMessage(chatId, msg);
}

// ─── Rappel expiration abonnement ────────────────────────────
async function subscriptionReminder(chatId, plan, daysLeft) {
  const urgency = daysLeft <= 1 ? '🔴' : daysLeft <= 2 ? '🟠' : '🟡';
  const msg =
    `${urgency} *Rappel — Abonnement ${plan}*\n\n` +
    `Votre abonnement expire dans *${daysLeft} jour${daysLeft > 1 ? 's' : ''}*.\n\n` +
    `Pour continuer le trading automatique :\n` +
    `📲 Tapez ⚙️ *Paramètres* → Abonnement\n\n` +
    `_Ne laissez pas votre bot s'arrêter !_`;

  return sendMessage(chatId, msg);
}

// ─── Alerte stop loss déclenché ───────────────────────────────
async function stopLossAlert(chatId, trade = {}) {
  const { symbol, loss, strategy } = trade;
  const safeLoss = typeof loss === 'number' && !isNaN(loss) ? loss : 0;
  const msg =
    `🛡 *Stop Loss déclenché — ${symbol}*\n\n` +
    `📉 Perte limitée : ${safeLoss.toFixed(2)} USDT\n` +
    `🤖 Stratégie : ${(strategy || '').toUpperCase()}\n\n` +
    `_Le Risk Manager a protégé votre capital._`;

  return sendMessage(chatId, msg);
}

// ─── Kill switch activé ───────────────────────────────────────
async function killSwitchAlert(chatId, reason = '') {
  const msg =
    `⛔ *Kill Switch activé*\n\n` +
    `Tout le trading a été stoppé.\n` +
    `${reason ? `Raison : ${reason}\n` : ''}` +
    `\nRelancez via 🤖 *Trading* → Démarrer.`;

  return sendMessage(chatId, msg);
}

// ─── Broadcast admin ──────────────────────────────────────────
async function broadcast(chatIds = [], message) {
  let sent = 0, failed = 0;
  for (const chatId of chatIds) {
    const ok = await sendMessage(chatId, message);
    ok ? sent++ : failed++;
    // Pause anti-flood Telegram (60ms entre chaque envoi)
    await new Promise(r => setTimeout(r, 60));
  }
  logger.info(`[NOTIFIER] Broadcast: ${sent} OK, ${failed} échecs`);
  return { sent, failed };
}

// ─── Notification paiement reçu (pour admin) ──────────────────
async function paymentReceived(adminChatId, userId, username, plan, screenshotInfo = '') {
  const msg =
    `💳 *Nouveau paiement reçu !*\n\n` +
    `👤 User : ${username || `ID:${userId}`}\n` +
    `💎 Plan demandé : ${plan}\n` +
    `${screenshotInfo ? `📸 Capture : ${screenshotInfo}\n` : ''}` +
    `\n*Pour activer :*\n` +
    `\`/activer ${userId} ${plan.toLowerCase().replace(' ', '_')} 30\``;

  return sendMessage(adminChatId, msg);
}

// ─── Signal broadcast ─────────────────────────────────────────
async function signalAlert(chatId, signal = {}) {
  const { symbol, type, rsi, trend, message: customMsg } = signal;

  if (customMsg) return sendMessage(chatId, customMsg);

  const typeEmoji = type === 'BUY' ? '🟢' : type === 'SELL' ? '🔴' : '🟡';
  const msg =
    `${typeEmoji} *Signal ${type} — ${symbol}*\n\n` +
    `${rsi   ? `📊 RSI : ${rsi}\n`       : ''}` +
    `${trend ? `📈 Tendance : ${trend}\n` : ''}` +
    `🕐 ${new Date().toLocaleTimeString('fr-FR')}\n\n` +
    `_Signal généré automatiquement par Nahouri Bot._`;

  return sendMessage(chatId, msg);
}

module.exports = {
  init,
  setBot,
  sendMessage,
  dailyReport,
  tradeExecuted,
  tradeClosed,
  subscriptionReminder,
  stopLossAlert,
  killSwitchAlert,
  broadcast,
  paymentReceived,
  signalAlert,
};