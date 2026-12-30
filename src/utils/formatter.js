'use strict';

// src/utils/formatter.js
// Nahouri Bot v6.0 — Utilitaires de formatage
// RÈGLE : Ce fichier ne doit JAMAIS importer d'autres modules du projet
//         Il contient uniquement des fonctions pures de formatage

// ─── Prix ─────────────────────────────────────────────────────────────────────
function formatPrice(n) {
  if (n === undefined || n === null) return '0.0000';
  const val = parseFloat(n);
  if (isNaN(val)) return '0.0000';
  if (val === 0)       return '0.0000';
  if (val < 0.0001)    return val.toFixed(8);
  if (val < 0.01)      return val.toFixed(6);
  if (val < 1)         return val.toFixed(4);
  return val.toFixed(2);
}

// ─── USDT ─────────────────────────────────────────────────────────────────────
function formatUSDT(n) {
  if (n === undefined || n === null) return '0.00 USDT';
  const val = parseFloat(n);
  if (isNaN(val)) return '0.00 USDT';
  const sign = val > 0 ? '+' : '';
  return `${sign}${val.toFixed(2)} USDT`;
}

// Alias pour compatibilité avec tout code qui appellerait formatCurrency
const formatCurrency = formatUSDT;

// ─── Pourcentage ──────────────────────────────────────────────────────────────
function formatPercent(n) {
  if (n === undefined || n === null) return '0.00%';
  const raw = parseFloat(n);
  if (isNaN(raw)) return '0.00%';
  const val  = Math.abs(raw) < 2 ? raw * 100 : raw;
  const sign = val >= 0 ? '+' : '';
  return `${sign}${val.toFixed(2)}%`;
}

// ─── Dates ────────────────────────────────────────────────────────────────────
function formatDate(d) {
  if (!d) return 'N/A';
  try {
    const date = new Date(d);
    if (isNaN(date.getTime())) return 'N/A';
    return date.toLocaleString('fr-FR');
  } catch { return 'N/A'; }
}

function formatShortDate(d) {
  if (!d) return 'N/A';
  try {
    const date = new Date(d);
    if (isNaN(date.getTime())) return 'N/A';
    return date.toLocaleDateString('fr-FR');
  } catch { return 'N/A'; }
}

// ─── Durée ────────────────────────────────────────────────────────────────────
function formatDuration(startDate, endDate) {
  if (!startDate) return 'N/A';
  try {
    const start    = new Date(startDate);
    const end      = endDate ? new Date(endDate) : new Date();
    if (isNaN(start.getTime()) || isNaN(end.getTime())) return 'N/A';
    const diffMins = Math.floor(Math.max(0, end - start) / 60000);
    if (diffMins < 1)    return '< 1 min';
    if (diffMins < 60)   return `${diffMins} min`;
    if (diffMins < 1440) return `${Math.floor(diffMins / 60)}h ${diffMins % 60}min`;
    return `${Math.floor(diffMins / 1440)}j ${Math.floor((diffMins % 1440) / 60)}h`;
  } catch { return 'N/A'; }
}

// ─── Nombre ───────────────────────────────────────────────────────────────────
function formatNumber(n) {
  if (n === undefined || n === null) return '0';
  const val = parseFloat(n);
  if (isNaN(val)) return '0';
  return val.toLocaleString('fr-FR');
}

// ─── Trade ────────────────────────────────────────────────────────────────────
function formatTrade(t) {
  if (!t) return 'Trade invalide';
  const sideEmoji = t.side === 'buy' ? '🟢 ACHAT' : '🔴 VENTE';
  const pnlUsdt   = t.pnlUsdt ?? t.pnl ?? 0;
  const pnlPct    = t.pnlPct ?? null;
  const pnlEmoji  = pnlUsdt >= 0 ? '✅' : '❌';
  const pnlLine   = pnlPct !== null
    ? `PnL : ${formatUSDT(pnlUsdt)} (${formatPercent(pnlPct)})`
    : `PnL : ${formatUSDT(pnlUsdt)}`;

  let msg = `${pnlEmoji} *${t.symbol || '?'}*\n`;
  msg += `Type : ${sideEmoji}\n`;
  msg += `Prix : ${formatPrice(t.price)}\n`;
  msg += `Montant : ${formatUSDT(t.amount)}\n`;
  msg += `${pnlLine}\n`;
  if (t.strategy) msg += `Stratégie : ${t.strategy}\n`;
  msg += `Date : ${formatDate(t.createdAt)}`;
  return msg;
}

// ─── Signal ───────────────────────────────────────────────────────────────────
function formatSignal(signal) {
  if (!signal) return 'Signal invalide';
  const dirEmoji =
    signal.direction === 'ACHAT 📈' ? '🟢'
    : signal.direction === 'VENTE 📉' ? '🔴'
    : '🟡';
  const confidence   = Math.min(100, Math.max(0, signal.confidence || 0));
  const filledBlocks = Math.floor(confidence / 10);
  const bar          = '█'.repeat(filledBlocks) + '░'.repeat(10 - filledBlocks);

  let msg = `${dirEmoji} *${signal.symbol || '?'}*\n`;
  msg += `Direction : ${signal.direction}\n`;
  msg += `Confiance : ${bar} ${confidence}%\n`;
  msg += `Prix : ${formatPrice(signal.price)}\n`;
  if (signal.rsi !== undefined && signal.rsi !== null) {
    msg += `RSI : ${parseFloat(signal.rsi).toFixed(1)}\n`;
  }
  return msg;
}

// ─── Commission ───────────────────────────────────────────────────────────────
function formatCommission(commission) {
  if (!commission) return 'Commission invalide';
  return `💰 ${formatUSDT(commission.amount)} — ${formatDate(commission.timestamp)}`;
}

// ─── Exports ──────────────────────────────────────────────────────────────────
module.exports = {
  formatPrice,
  formatUSDT,
  formatCurrency,   // alias de formatUSDT — compatibilité
  formatPercent,
  formatDate,
  formatShortDate,
  formatDuration,
  formatNumber,
  formatTrade,
  formatSignal,
  formatCommission,
};