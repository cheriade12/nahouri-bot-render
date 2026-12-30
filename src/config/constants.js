'use strict';

// src/config/constants.js
// Nahouri Bot v5.1 — CommonJS EXCLUSIF

// ─── BOT ──────────────────────────────────────────────────────────────────────
const BOT_NAME    = 'Nahouri Bot';
const BOT_VERSION = '5.1.0';

// ─── TAUX DE CHANGE ───────────────────────────────────────────────────────────
// Taux fixe utilisé pour toutes les conversions USDT → FCFA affichées dans le bot.
const FX_RATE_FCFA_PER_USDT = 600; // 1 USDT = 600 FCFA

// ─── PLANS ET COMMISSIONS ─────────────────────────────────────────────────────
const PLANS = {
  gratuit:     { label: 'Gratuit',     prix: 0,     commission: 0.07, emoji: '🆓' },
  standard:    { label: 'Standard',    prix: 3000,  commission: 0.04, emoji: '⭐' },
  vip:         { label: 'VIP',         prix: 7000,  commission: 0.01, emoji: '💎' },
  haute_gamme: { label: 'Haute Gamme', prix: 12000, commission: 0.00, emoji: '👑' },
};

const COMMISSION_RATE = {
  free:        0.07,
  gratuit:     0.07,
  standard:    0.04,
  vip:         0.01,
  haute_gamme: 0.00,
};

// ─── PAIEMENTS MOBILE MONEY ───────────────────────────────────────────────────
const PAYMENT_METHODS = {
  orange_money:  { label: 'Orange Money',  code: process.env.PAYMENT_ORANGE  || '*144*10*74512280*' },
  moov_money:    { label: 'Moov Money',    code: process.env.PAYMENT_MOOV    || '*555*2*1*60798725*' },
  telecel_money: { label: 'Telecel Money', code: process.env.PAYMENT_TELECEL || '*808*2*1*58768397*' },
  wave:          { label: 'Wave',          code: process.env.PAYMENT_WAVE    || '74512280' },
  whatsapp:      { label: 'WhatsApp',      code: '+226 74512280' },
};

// ─── PAIRES CRYPTO ────────────────────────────────────────────────────────────
const DEFAULT_PAIRS = [
  'BTC/USDT', 'ETH/USDT', 'BNB/USDT',
  'SOL/USDT', 'XRP/USDT', 'ADA/USDT',
];

// ─── STRATÉGIES ───────────────────────────────────────────────────────────────
const STRATEGIES = {
  dca:          { label: 'DCA',          phase: 1, description: 'Achat régulier — lisse le prix' },
  grid:         { label: 'Grid Trading', phase: 1, description: 'Ordres en fourchette — profite de la volatilité' },
  scalping:     { label: 'Scalping IA',  phase: 2, description: 'Trades 5-30min — RSI+MACD+DeepSeek' },
  swing:        { label: 'Swing',        phase: 2, description: 'Tendances 1-7 jours — 4H+1D' },
  copytrading:  { label: 'Copy Trading', phase: 3, description: 'Copier meilleurs traders — Haute Gamme uniquement' },
};

// ─── RISQUE ───────────────────────────────────────────────────────────────────
const RISK = {
  MAX_DRAWDOWN_PCT:   15,
  STOP_LOSS_DEFAULT:  5,
  TAKE_PROFIT_DEFAULT:10,
  MAX_OPEN_TRADES:    5,
  TRADE_AMOUNT_MIN:   10,
  TRADE_AMOUNT_MAX:   1000,
};

// ─── INDICATEURS TECHNIQUES ───────────────────────────────────────────────────
const INDICATORS = {
  RSI_PERIOD:      14,
  RSI_OVERSOLD:    30,
  RSI_OVERBOUGHT:  70,
  MACD_FAST:       12,
  MACD_SLOW:       26,
  MACD_SIGNAL:     9,
  BB_PERIOD:       20,
  BB_STD:          2,
};

// ─── CRON SCHEDULES ───────────────────────────────────────────────────────────
const CRON = {
  MARKET_SCAN:    '*/5 * * * *',     // toutes les 5 minutes
  DCA_EXECUTE:    '0 * * * *',       // toutes les heures
  DAILY_REPORT:   '0 8 * * *',       // 8h00 chaque jour
  COMMISSION_RUN: '0 0 * * *',       // minuit chaque jour
  KEEPALIVE:      '*/10 * * * *',    // toutes les 10 minutes
};

// ─── EMOJIS ───────────────────────────────────────────────────────────────────
const EMOJIS = {
  SUCCESS:    '✅',
  ERROR:      '❌',
  WARNING:    '⚠️',
  INFO:       'ℹ️',
  LOADING:    '⏳',
  MONEY:      '💰',
  CHART_UP:   '📈',
  CHART_DOWN: '📉',
  ROCKET:     '🚀',
  SHIELD:     '🛡️',
  TARGET:     '🎯',
  BELL:       '🔔',
  LOCK:       '🔒',
  CROWN:      '👑',
  DIAMOND:    '💎',
  STAR:       '⭐',
  FIRE:       '🔥',
};

// ─── MESSAGES SYSTÈME ─────────────────────────────────────────────────────────
const MESSAGES = {
  ERROR_GENERIC:   '❌ Une erreur est survenue. Réessaie dans quelques instants.',
  LOADING:         '⏳ Analyse en cours...',
  MAINTENANCE:     '⚠️ Bot en maintenance. Reviens dans quelques minutes.',
  NO_DATA:         'ℹ️ Aucune donnée disponible pour le moment.',
};

module.exports = {
  BOT_NAME,
  BOT_VERSION,
  FX_RATE_FCFA_PER_USDT,
  PLANS,
  COMMISSION_RATE,
  PAYMENT_METHODS,
  DEFAULT_PAIRS,
  STRATEGIES,
  RISK,
  INDICATORS,
  CRON,
  EMOJIS,
  MESSAGES,
};