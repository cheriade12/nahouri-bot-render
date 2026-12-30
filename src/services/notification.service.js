'use strict';

// src/services/notification.service.js
// Nahouri Bot v6.0 — Envoi notifications Telegram aux utilisateurs

const logger = require('../utils/logger');

let botInstance = null;

// ─── Initialisation avec l'instance Telegraf ──────────────────────────────────
function initNotifier(bot) {
  botInstance = bot;
  logger.info('[notification.service] Notifier initialisé');
}

// ─── Envoi message simple ─────────────────────────────────────────────────────
async function sendMessage(telegramId, text, options = {}) {
  try {
    if (!botInstance) throw new Error('Bot non initialisé');
    await botInstance.telegram.sendMessage(String(telegramId), text, {
      parse_mode: 'HTML',
      ...options,
    });
    return true;
  } catch (err) {
    logger.error(`[notification.service] sendMessage ${telegramId}: ${err.message}`);
    return false;
  }
}

// ─── Notification au propriétaire (admin) ────────────────────────────────────
// Appelée par : callback.handler.js (handleConfirmUpgrade)
async function notifyOwner(text) {
  try {
    const ownerId = process.env.ADMIN_TELEGRAM_ID;
    if (!ownerId) {
      logger.warn('[notification.service] ADMIN_TELEGRAM_ID non défini');
      return false;
    }
    return sendMessage(ownerId, text);
  } catch (err) {
    logger.error(`[notification.service] notifyOwner: ${err.message}`);
    return false;
  }
}

// ─── Notification trade ouvert ────────────────────────────────────────────────
async function notifyTradeOpen(telegramId, trade) {
  const text =
    `🚀 <b>Trade ouvert</b>\n\n` +
    `📊 Paire      : <b>${trade.symbol}</b>\n` +
    `📈 Direction  : <b>${trade.side === 'buy' ? 'ACHAT' : 'VENTE'}</b>\n` +
    `💰 Prix entrée: <b>$${trade.entryPrice}</b>\n` +
    `📦 Montant    : <b>${trade.amount} USDT</b>\n` +
    `🎯 Stratégie  : <b>${(trade.strategy || '').toUpperCase()}</b>\n` +
    (trade.stopLoss   ? `🛡️ Stop Loss   : <b>$${trade.stopLoss}</b>\n`   : '') +
    (trade.takeProfit ? `🎯 Take Profit : <b>$${trade.takeProfit}</b>\n` : '') +
    `\n⏱️ ${new Date().toLocaleTimeString('fr-FR')}`;

  return sendMessage(telegramId, text);
}

// ─── Notification trade fermé ─────────────────────────────────────────────────
async function notifyTradeClose(telegramId, result) {
  const pnlEmoji = result.isWin ? '✅' : '❌';
  const sign     = result.pnlUsdt >= 0 ? '+' : '';

  const text =
    `${pnlEmoji} <b>Trade fermé</b>\n\n` +
    `📊 Paire        : <b>${result.symbol}</b>\n` +
    `💰 Prix entrée  : <b>$${result.entryPrice}</b>\n` +
    `💰 Prix sortie  : <b>$${result.closePrice}</b>\n` +
    `📈 PnL          : <b>${sign}${result.pnlUsdt} USDT (${sign}${result.pnlPct}%)</b>\n` +
    `💸 Commission   : <b>${result.commission} USDT</b>\n` +
    `💵 Net          : <b>${result.netPnl} USDT</b>\n` +
    `\n⏱️ ${new Date().toLocaleTimeString('fr-FR')}`;

  return sendMessage(telegramId, text);
}

// ─── Notification commission prélevée ────────────────────────────────────────
// Appelée par : commission.service.js (processTradeCommission)
// Alias : sendCommissionNotification (nom utilisé dans commission.service.js)
async function sendCommissionNotification(telegramId, data) {
  const {
    symbol, strategy, netProfit,
    commissionAmount, netAfterCommission,
    rate, plan,
  } = data;

  const sign = netProfit >= 0 ? '+' : '';

  const text =
    `💸 <b>Commission prélevée</b>\n\n` +
    `📊 Paire       : <b>${symbol}</b>\n` +
    `🎯 Stratégie   : <b>${(strategy || '').toUpperCase()}</b>\n` +
    `💰 Profit brut : <b>${sign}${netProfit?.toFixed(4)} USDT</b>\n` +
    `💸 Commission  : <b>${commissionAmount?.toFixed(4)} USDT</b> (${rate?.toFixed(1)}% — plan ${plan})\n` +
    `✅ Net reçu    : <b>${netAfterCommission?.toFixed(4)} USDT</b>\n\n` +
    `💡 Réduisez votre commission : /subscription`;

  return sendMessage(telegramId, text);
}

// ─── Alias pour compatibilité (notifyCommission = ancienne API) ───────────────
async function notifyCommission(telegramId, commission, plan) {
  return sendCommissionNotification(telegramId, {
    symbol:            'N/A',
    strategy:          'N/A',
    netProfit:         commission,
    commissionAmount:  commission,
    netAfterCommission:0,
    rate:              0,
    plan:              plan || 'gratuit',
  });
}

// ─── Notification signal de marché ────────────────────────────────────────────
async function notifySignal(telegramId, signal) {
  const change  = signal.change24h !== null
    ? `${signal.change24h > 0 ? '+' : ''}${signal.change24h}%`
    : 'N/A';
  const reasons = signal.reasons?.length
    ? signal.reasons.map(r => `  • ${r}`).join('\n')
    : '  • Marché neutre';

  const text =
    `${signal.emoji} <b>Signal ${signal.symbol}</b>\n\n` +
    `💰 Prix    : <b>$${signal.price?.toLocaleString('fr-FR')}</b>\n` +
    `📈 24h     : <b>${change}</b>\n` +
    `📊 RSI     : <b>${signal.rsi ?? 'N/A'}</b>\n` +
    `🎯 Signal  : <b>${signal.signal}</b> (${signal.force})\n\n` +
    `📌 Raisons :\n${reasons}\n\n` +
    `⚠️ Indicatif — pas un conseil financier\n` +
    `⏱️ ${new Date(signal.timestamp).toLocaleTimeString('fr-FR')}`;

  return sendMessage(telegramId, text);
}

// ─── Notification kill switch déclenché ──────────────────────────────────────
async function notifyKillSwitch(telegramId, drawdown) {
  const text =
    `🛡️ <b>KILL SWITCH ACTIVÉ</b>\n\n` +
    `⚠️ Drawdown de <b>${drawdown.toFixed(2)}%</b> détecté.\n` +
    `🔴 Trading automatiquement arrêté pour protéger votre capital.\n\n` +
    `Vérifiez votre portfolio et relancez via /trading une fois la situation stabilisée.`;

  return sendMessage(telegramId, text);
}

// ─── Rapport journalier ───────────────────────────────────────────────────────
async function notifyDailyReport(telegramId, stats) {
  const sign  = stats.monthlyGain >= 0 ? '+' : '';
  const emoji = stats.monthlyGain >= 0 ? '📈' : '📉';

  const text =
    `📊 <b>Rapport journalier — Nahouri Bot</b>\n\n` +
    `${emoji} Gain du mois    : <b>${sign}${stats.monthlyGain?.toFixed(2)} USDT</b>\n` +
    `🔢 Total trades    : <b>${stats.totalTrades}</b>\n` +
    `✅ Trades gagnants : <b>${stats.winningTrades}</b>\n` +
    `❌ Trades perdants : <b>${stats.losingTrades}</b>\n` +
    `🎯 Taux réussite   : <b>${stats.winRate}%</b>\n` +
    `💸 Commissions     : <b>${stats.monthlyCommission?.toFixed(4)} USDT</b>\n\n` +
    `Bonne journée ! 🚀`;

  return sendMessage(telegramId, text);
}

// ─── Broadcast à plusieurs utilisateurs ──────────────────────────────────────
async function broadcastMessage(telegramIds, text) {
  let success = 0;
  let failed  = 0;

  for (const id of telegramIds) {
    const ok = await sendMessage(id, text);
    if (ok) success++; else failed++;
    await new Promise(r => setTimeout(r, 50)); // Anti rate-limit Telegram
  }

  logger.info(`[notification.service] Broadcast — ${success} OK / ${failed} échecs`);
  return { success, failed };
}

module.exports = {
  initNotifier,
  sendMessage,
  notifyOwner,              // ✅ Appelé par callback.handler.js
  notifyTradeOpen,
  notifyTradeClose,
  sendCommissionNotification, // ✅ Appelé par commission.service.js
  notifyCommission,           // Alias compatibilité
  notifySignal,
  notifyKillSwitch,
  notifyDailyReport,
  broadcastMessage,
};