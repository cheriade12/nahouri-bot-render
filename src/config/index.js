// ============================================================
// src/config/index.js — Nahouri Bot v5.1
// Configuration centralisée — CommonJS UNIQUEMENT
// Taux commission mis à jour : 7% / 4% / 1% / 0%
// VIP : 7 000 FCFA/mois
// ============================================================

'use strict';
require('dotenv').config();

const config = {

  // ─── Environnement ─────────────────────────────────────────
  env: {
    // Bot Telegram
    BOT_TOKEN: process.env.BOT_TOKEN
            || process.env.TELEGRAM_BOT_TOKEN
            || '',

    // Environnement
    NODE_ENV: process.env.NODE_ENV || 'development',
    PORT:     parseInt(process.env.PORT || '10000'),

    // Admin / Owner
    ADMIN_TELEGRAM_ID:     process.env.ADMIN_TELEGRAM_ID
                        || process.env.OWNER_TELEGRAM_ID
                        || '',

    BINANCE_API_KEY:       process.env.BINANCE_API_KEY
                        || process.env.OWNER_BINANCE_API_KEY
                        || '',

    BINANCE_SECRET_KEY:    process.env.BINANCE_SECRET_KEY
                        || process.env.OWNER_BINANCE_SECRET
                        || '',

    // Commission plan Gratuit = 7%
    COMMISSION_RATE: parseFloat(process.env.COMMISSION_RATE || '0.07'),

    // Firebase Firestore (BASE DE DONNÉES UNIQUE — pas de MongoDB)
    FIREBASE_PROJECT_ID:   process.env.FIREBASE_PROJECT_ID   || '',
    FIREBASE_CLIENT_EMAIL: process.env.FIREBASE_CLIENT_EMAIL || '',
    FIREBASE_PRIVATE_KEY:  (process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n'),
    FIREBASE_DATABASE_URL: process.env.FIREBASE_DATABASE_URL || '',

    // Chiffrement AES-256-CBC (clés Binance utilisateurs)
    ENCRYPTION_KEY: process.env.ENCRYPTION_KEY || '',
    ENCRYPTION_IV:  process.env.ENCRYPTION_IV  || '',

    // DeepSeek IA (Phase 2)
    DEEPSEEK_API_KEY: process.env.DEEPSEEK_API_KEY || '',

    // URL Render (keep-alive)
    APP_URL: process.env.NAHOURI_BOT_URL
          || process.env.RENDER_URL
          || process.env.APP_URL
          || 'https://nahouri-app.onrender.com',

    // Paiements Mobile Money (Burkina Faso)
    PAYMENT_ORANGE:  process.env.PAYMENT_ORANGE  || '74512280',
    PAYMENT_MOOV:    process.env.PAYMENT_MOOV    || '60798725',
    PAYMENT_WAVE:    process.env.PAYMENT_WAVE    || '74512280',
    PAYMENT_TELECEL: process.env.PAYMENT_TELECEL || '58768397',
  },

  // ─── Plans d'abonnement ────────────────────────────────────
  // RÈGLE ABSOLUE : Plan Gratuit = accès COMPLET
  // La commission est la SEULE différence entre les plans
  subscription: {
    gratuit: {
      name:         'Gratuit',
      price_fcfa:   0,
      commission:   0.07,   // 7% sur gains nets uniquement
      strategies:   ['dca', 'grid', 'scalping', 'swing', 'copytrading'],
      max_pairs:    -1,     // illimité
      signals:      true,
      trading_auto: true,
      copy_trading: true,
    },
    standard: {
      name:         'Standard',
      price_fcfa:   3000,
      commission:   0.04,   // 4% sur gains nets
      strategies:   ['dca', 'grid', 'scalping', 'swing', 'copytrading'],
      max_pairs:    -1,
      signals:      true,
      trading_auto: true,
      copy_trading: true,
    },
    vip: {
      name:         'VIP',
      price_fcfa:   7000,
      commission:   0.01,   // 1% sur gains nets
      strategies:   ['dca', 'grid', 'scalping', 'swing', 'copytrading'],
      max_pairs:    -1,
      signals:      true,
      trading_auto: true,
      copy_trading: true,
    },
    haute_gamme: {
      name:         'Haute Gamme',
      price_fcfa:   12000,
      commission:   0.00,   // 0% sur gains nets
      strategies:   ['dca', 'grid', 'scalping', 'swing', 'copytrading'],
      max_pairs:    -1,
      signals:      true,
      trading_auto: true,
      copy_trading: true,
    },
  },

  // ─── Trading ───────────────────────────────────────────────
  trading: {
    MAX_POSITIONS:       parseInt(process.env.MAX_POSITIONS      || '5'),
    DEFAULT_LEVERAGE:    parseInt(process.env.DEFAULT_LEVERAGE   || '1'),
    MAX_DRAWDOWN_PCT:    parseFloat(process.env.MAX_DRAWDOWN_PCT || '0.15'),
    MIN_TRADE_USDT:      parseFloat(process.env.MIN_TRADE_USDT   || '10'),
    DEFAULT_STRATEGY:    process.env.DEFAULT_STRATEGY || 'dca',
    SUPPORTED_EXCHANGES: ['binance', 'bybit', 'okx'],
    KILL_SWITCH_PCT:     0.15,  // Stop total si drawdown > 15%
  },

  // ─── Binance WebSocket ─────────────────────────────────────
  binance: {
    testnet:          process.env.BINANCE_TESTNET === 'true',
    base_url_live:    'https://api.binance.com',
    base_url_testnet: 'https://testnet.binance.vision',
    ws_url_live:      'wss://stream.binance.com:9443',
    ws_url_testnet:   'wss://testnet.binance.vision',
  },

  // ─── Raccourcis directs (compatibilité autres modules) ─────
  get PORT()            { return this.env.PORT; },
  get BOT_TOKEN()       { return this.env.BOT_TOKEN; },
  get NODE_ENV()        { return this.env.NODE_ENV; },
  get APP_URL()         { return this.env.APP_URL; },
  get COMMISSION_RATE() { return this.env.COMMISSION_RATE; },
};

// ─── Validation au démarrage ───────────────────────────────────
function validateConfig() {
  const errors = [];

  if (!config.env.BOT_TOKEN) {
    errors.push('BOT_TOKEN / TELEGRAM_BOT_TOKEN');
  }
  if (!config.env.FIREBASE_PROJECT_ID) {
    errors.push('FIREBASE_PROJECT_ID');
  }
  if (!config.env.FIREBASE_CLIENT_EMAIL) {
    errors.push('FIREBASE_CLIENT_EMAIL');
  }
  if (!config.env.FIREBASE_PRIVATE_KEY) {
    errors.push('FIREBASE_PRIVATE_KEY');
  }

  if (errors.length > 0) {
    throw new Error(`[CONFIG] Variables manquantes : ${errors.join(', ')}`);
  }

  if (!config.env.ADMIN_TELEGRAM_ID) {
    console.warn('[CONFIG] ⚠️  ADMIN_TELEGRAM_ID non défini — commandes /admin désactivées');
  }
  if (!config.env.ENCRYPTION_KEY || !config.env.ENCRYPTION_IV) {
    console.warn('[CONFIG] ⚠️  ENCRYPTION_KEY / ENCRYPTION_IV manquants — chiffrement clés API désactivé');
    console.warn('[CONFIG]     Générer avec PowerShell :');
    console.warn('[CONFIG]     KEY : -join ((1..32) | ForEach-Object { \'{0:x2}\' -f (Get-Random -Max 256) })');
    console.warn('[CONFIG]     IV  : -join ((1..16) | ForEach-Object { \'{0:x2}\' -f (Get-Random -Max 256) })');
  }
  if (!config.env.DEEPSEEK_API_KEY) {
    console.warn('[CONFIG] ℹ️  DEEPSEEK_API_KEY absent — IA DeepSeek désactivée (Phase 2)');
  }

  console.log('[CONFIG] ✅ Configuration validée — Nahouri Bot v5.1');
  console.log(`[CONFIG]    Environnement : ${config.env.NODE_ENV}`);
  console.log(`[CONFIG]    Port          : ${config.env.PORT}`);
  console.log(`[CONFIG]    Commission    : ${config.env.COMMISSION_RATE * 100}% (plan Gratuit)`);
}

// ─── Exports CommonJS ──────────────────────────────────────────
module.exports                = config;
module.exports.config         = config;
module.exports.default        = config;
module.exports.validateConfig = validateConfig;