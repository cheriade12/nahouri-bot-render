'use strict';

const db = require('../../storage/database');
const { show, kb, MENU_BTN, mdEscape } = require('../ui');

const n = (v, d = 4) => (Number(v) || 0).toFixed(d);

async function render(ctx) {
  const id = String(ctx.from.id);
  const [open, hist] = await Promise.all([db.getOpenTrades(id), db.getTradeHistory(id, 5)]);

  let text = '💼 *Portefeuille*\n\n';
  text += `📂 *Positions ouvertes (${open.length})*\n`;
  if (!open.length) text += '_Aucune position ouverte._\n';
  open.slice(0, 8).forEach((t) => {
    text += `• ${mdEscape(t.symbol || '?')} · ${mdEscape((t.strategy || '').toUpperCase())} · entrée ${n(t.entryPrice, 2)}\n`;
  });

  text += '\n📜 *Derniers trades clôturés*\n';
  if (!hist.length) text += '_Aucun trade clôturé._\n';
  hist.forEach((t) => {
    const net = Number(t.netPnl ?? t.pnlUsdt) || 0;
    text += `${net >= 0 ? '✅' : '❌'} ${mdEscape(t.symbol || '?')} · net ${net >= 0 ? '+' : ''}${n(net)} USDT\n`;
  });

  text += '\n_Historique enregistré. Solde en direct : disponible avec le moteur de trading._';
  return show(ctx, text, kb([[{ text: '📊 Tableau de bord', callback_data: 'dashboard' }], MENU_BTN]));
}

async function portfolioCommand(ctx) { return render(ctx); }
async function handlePortfolioCallback(ctx) { return render(ctx); }

module.exports = { portfolioCommand, handlePortfolioCallback };