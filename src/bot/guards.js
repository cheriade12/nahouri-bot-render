'use strict';

// Fonctions pures (testables) : qui est admin, quels boutons sont suspendus ou verrouillés.
const SUSPENDED_PREFIXES = [
  'withdrawal', 'fiat_', 'copy_', 'pool', 'insurance', 'volatility', 'enterprise', 'pro_',
  'signals_premium', 'signals_buy', 'signals_confirm', 'tournament', 'leaderboard', 'backtest', 'alert', 'avis_',
];
const LOCKED_EXACT = new Set(['start_trading', 'trade_toggle', 'select_strategy', 'select_symbol', 'risk_settings']);
const LOCKED_PREFIXES = ['trade_', 'strategy_', 'symbol_', 'amount_', 'signal_exec_', 'set_sl_', 'set_tp_'];

const isSuspendedCallback = (d = '') => SUSPENDED_PREFIXES.some((p) => d.startsWith(p));
const isLockedTradingCallback = (d = '') => LOCKED_EXACT.has(d) || LOCKED_PREFIXES.some((p) => d.startsWith(p));
const isValidTelegramId = (s) => /^\d{5,15}$/.test(String(s));

function isAdminId(id) {
  const admin = String(process.env.ADMIN_TELEGRAM_ID || '').trim();
  return isValidTelegramId(admin) && String(id) === admin;
}

module.exports = { isSuspendedCallback, isLockedTradingCallback, isValidTelegramId, isAdminId };