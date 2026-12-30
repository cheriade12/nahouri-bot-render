'use strict';

const logger = require('../../utils/logger');
const db = require('../../storage/database');
const { show, kb, MENU_BTN, mdEscape } = require('../ui');
const { planOrDefault } = require('../../config/plans');

const n = (v, d = 2) => (Number(v) || 0).toFixed(d);

async function render(ctx) {
  const id = String(ctx.from.id);
  const user = await db.getUser(id, { includeSecrets: false });
  if (!user) return show(ctx, 'Tape /start pour créer ton compte.', kb([MENU_BTN]));
  const [open, stats] = await Promise.all([db.getOpenTrades(id), db.getUserStats(id)]);
  const plan = planOrDefault(user.plan);
  const net = Number(stats.netProfit) || 0;

  const text =
    '📊 *Tableau de bord*\n\n' +
    `👤 ${mdEscape(user.displayName || user.firstName || 'Trader')}\n` +
    `🏷️ Plan : ${plan.label}\n` +
    `🔗 Binance : ${user.binanceConnected ? '✅ clés enregistrées' : '❌ non connecté'}\n` +
    '🔒 Mode : trading réel verrouillé (mise à niveau sécurité)\n\n' +
    `📂 Positions ouvertes : *${open.length}*\n` +
    `📦 Trades enregistrés : *${stats.totalTrades || 0}* · réussite : *${n(stats.winRate, 1)} %*\n` +
    `💰 Résultat net enregistré : *${net >= 0 ? '+' : ''}${n(net, 4)} USDT*\n\n` +
    '_Les résultats passés ne garantissent pas les résultats futurs. Le trading comporte un risque de perte._';

  return show(ctx, text, kb([
    [{ text: '💼 Portefeuille', callback_data: 'portfolio' }, { text: '🧪 Démo', callback_data: 'demo_activate' }],
    [{ text: '⚙️ Paramètres', callback_data: 'settings' }, { text: '💎 Plans', callback_data: 'plans' }],
    MENU_BTN,
  ]));
}

async function dashboardCommand(ctx) { return render(ctx); }
async function handleDashboardCallback(ctx) { return render(ctx); }

module.exports = { dashboardCommand, handleDashboardCallback };