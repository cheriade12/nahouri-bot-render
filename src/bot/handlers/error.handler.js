'use strict';

/**
 * NAHOURI BOT v5.1 — error.handler.js
 * FIX v5.1 : const logger = require(...) sans destructuring
 */

const { db } = require('../../storage/database');
const logger = require('../../utils/logger'); // ✅ sans destructuring { logger }

// ─────────────────────────────────────────────
// CONSTANTES
// ─────────────────────────────────────────────

const ADMIN_ID        = process.env.ADMIN_TELEGRAM_ID;
const COLLECTION_LOGS = 'error_logs';

const BINANCE_ERROR_CODES = {
  '-1000': 'Erreur inconnue côté Binance.',
  '-1001': 'Déconnexion interne Binance. Réessaie.',
  '-1002': 'Non autorisé — vérifie tes clés API.',
  '-1003': 'Trop de requêtes — limite atteinte. Patiente.',
  '-1013': 'Montant trop petit pour trader sur cette paire.',
  '-1021': 'Décalage horloge serveur. Contacte le support.',
  '-1022': 'Signature API invalide — clés corrompues ?',
  '-1100': 'Paramètre illégal dans la requête.',
  '-1121': 'Paire de trading invalide.',
  '-2010': 'Ordre refusé — solde insuffisant.',
  '-2011': 'Ordre inconnu — déjà annulé ?',
  '-2013': 'Ordre introuvable.',
  '-2014': 'Format clé API invalide.',
  '-2015': 'Clé API invalide, IP non autorisée ou permissions insuffisantes.',
  '-2019': 'Marge insuffisante.',
  '-3000': 'Erreur interne Binance.',
  '-3001': 'Permission refusée — active le trading sur tes clés.',
  '-4000': 'Quantité d\'ordre invalide.',
  '-4001': 'Prix invalide.',
  '-4003': 'Quantité inférieure au minimum requis.',
  '-4004': 'Quantité supérieure au maximum autorisé.',
  '-4164': 'Quantité notionnelle trop faible (min ~10 USDT).'
};

const ERROR_TYPES = {
  BINANCE_AUTH:    'binance_auth',
  BINANCE_TRADE:   'binance_trade',
  BINANCE_NETWORK: 'binance_network',
  FIREBASE:        'firebase',
  TELEGRAM:        'telegram',
  MIDDLEWARE:      'middleware',
  STRATEGY:        'strategy',
  UNKNOWN:         'unknown'
};

// ─────────────────────────────────────────────
// CLASSIFICATION
// ─────────────────────────────────────────────

function classifyError(err) {
  const message = err.message || '';
  const code    = err.code || err.errorCode || (err.response && err.response.data && err.response.data.code);

  if (code === -2015 || code === '-2015' || message.includes('Invalid API-key') || message.includes('API-key format invalid')) {
    return { type: ERROR_TYPES.BINANCE_AUTH, userMessage: '🔑 Tes clés API Binance sont invalides ou ont été révoquées.\n\nVa dans *Paramètres > Gérer Binance* pour les mettre à jour.', adminDetails: `Binance auth error: ${message}`, critical: false };
  }
  if (code === -1002 || code === '-1002' || message.includes('Unauthorized')) {
    return { type: ERROR_TYPES.BINANCE_AUTH, userMessage: '🔒 Accès refusé par Binance.\n\nVérifie que tes clés API ont bien les permissions *Lecture* et *Trading* activées.', adminDetails: `Binance unauthorized: ${message}`, critical: false };
  }
  if (code === -3001 || code === '-3001') {
    return { type: ERROR_TYPES.BINANCE_AUTH, userMessage: '⚠️ La permission *Trading* n\'est pas activée sur tes clés API Binance.', adminDetails: `Binance trading permission denied: ${message}`, critical: false };
  }
  if (code === -2010 || code === '-2010' || message.includes('insufficient balance')) {
    return { type: ERROR_TYPES.BINANCE_TRADE, userMessage: '💰 Solde insuffisant sur ton compte Binance pour exécuter ce trade.', adminDetails: `Binance insufficient balance: ${message}`, critical: false };
  }
  if (code && BINANCE_ERROR_CODES[String(code)]) {
    return { type: ERROR_TYPES.BINANCE_TRADE, userMessage: `⚠️ Binance : ${BINANCE_ERROR_CODES[String(code)]}`, adminDetails: `Binance error ${code}: ${message}`, critical: false };
  }
  if (message.includes('ECONNREFUSED') || message.includes('ETIMEDOUT') || message.includes('ENOTFOUND') || message.includes('socket hang up')) {
    return { type: ERROR_TYPES.BINANCE_NETWORK, userMessage: '🌐 Problème de connexion à Binance. Le bot va réessayer automatiquement.', adminDetails: `Network error: ${message}`, critical: true };
  }
  if (message.includes('DEADLINE_EXCEEDED') || message.includes('UNAVAILABLE') || message.includes('Firestore') || (err.code && String(err.code).startsWith('firestore/'))) {
    return { type: ERROR_TYPES.FIREBASE, userMessage: '🗄️ Problème de base de données temporaire. Réessaie dans quelques secondes.', adminDetails: `Firebase error: ${message}`, critical: true };
  }
  if (message.includes('ETELEGRAM') || message.includes('chat not found') || message.includes('bot was blocked') || message.includes('user is deactivated')) {
    return { type: ERROR_TYPES.TELEGRAM, userMessage: null, adminDetails: `Telegram error: ${message}`, critical: false };
  }
  if (message.includes('message is not modified') || message.includes('query is too old')) {
    return { type: ERROR_TYPES.TELEGRAM, userMessage: null, adminDetails: `Telegram benign: ${message}`, critical: false };
  }
  if (message.includes('strategy') || message.includes('Strategy') || message.includes('DCA') || message.includes('Grid') || message.includes('Scalp')) {
    return { type: ERROR_TYPES.STRATEGY, userMessage: '📊 Une erreur est survenue dans le moteur de trading. Le bot continue sur les autres stratégies.', adminDetails: `Strategy error: ${message}`, critical: false };
  }
  return { type: ERROR_TYPES.UNKNOWN, userMessage: '⚠️ Une erreur inattendue est survenue. Elle a été enregistrée.\n\nUtilise /start si le problème persiste.', adminDetails: `Unknown error: ${message}\nStack: ${err.stack || 'N/A'}`, critical: false };
}

// ─────────────────────────────────────────────
// PERSISTANCE FIREBASE
// ─────────────────────────────────────────────

async function logErrorToFirebase(errorData) {
  try {
    await db.collection(COLLECTION_LOGS).add({ ...errorData, createdAt: new Date().toISOString() });
  } catch (fbErr) {
    logger.error('[error.handler] Impossible de logger dans Firebase', { err: fbErr.message });
  }
}

// ─────────────────────────────────────────────
// NOTIFICATION ADMIN
// ─────────────────────────────────────────────

async function notifyAdmin(bot, errorInfo, ctx) {
  if (!ADMIN_ID) return;
  try {
    const userInfo   = ctx ? `👤 User: ${ctx.from ? ctx.from.id : 'N/A'} (@${ctx.from ? (ctx.from.username || 'sans username') : 'N/A'})` : '👤 User: hors contexte';
    const actionInfo = ctx && ctx.updateType ? `🎯 Action: ${ctx.updateType}` : '🎯 Action: inconnue';
    const message =
      `🚨 *ERREUR NAHOURI BOT*\n\n` +
      `🔴 Type: \`${errorInfo.type}\`\n${userInfo}\n${actionInfo}\n` +
      `⏰ \`${new Date().toLocaleString('fr-FR', { timeZone: 'Africa/Ouagadougou' })}\`\n\n` +
      `📋 *Détails :*\n\`\`\`\n${errorInfo.adminDetails.slice(0, 800)}\n\`\`\``;
    await bot.telegram.sendMessage(ADMIN_ID, message, { parse_mode: 'Markdown' });
  } catch (notifErr) {
    logger.error('[error.handler] notifyAdmin failed', { err: notifErr.message });
  }
}

// ─────────────────────────────────────────────
// HANDLER PRINCIPAL
// ─────────────────────────────────────────────

async function handleError(err, ctx, bot, source = 'unknown') {
  const errorInfo  = classifyError(err);
  const telegramId = ctx && ctx.from ? String(ctx.from.id) : null;

  logger.error(`[${source}] ${errorInfo.type}`, { telegramId, type: errorInfo.type, message: err.message, stack: err.stack });

  logErrorToFirebase({
    source, type: errorInfo.type, telegramId,
    message: err.message, stack: err.stack || null,
    adminDetails: errorInfo.adminDetails, critical: errorInfo.critical,
    updateType: ctx ? ctx.updateType : null
  }).catch(() => {});

  if (errorInfo.critical || errorInfo.type === ERROR_TYPES.BINANCE_AUTH) {
    await notifyAdmin(bot, errorInfo, ctx);
  }

  if (ctx && errorInfo.userMessage) {
    try {
      await ctx.replyWithMarkdown(errorInfo.userMessage);
    } catch (replyErr) {
      logger.warn('[error.handler] Impossible de répondre au user', { err: replyErr.message });
    }
  }
}

// ─────────────────────────────────────────────
// ENREGISTREMENT SUR LE BOT
// ─────────────────────────────────────────────

function registerErrorHandler(bot) {
  bot.catch(async (err, ctx) => {
    await handleError(err, ctx, bot, 'telegraf.catch');
  });

  process.on('uncaughtException', (err) => {
    logger.error('[error.handler] uncaughtException', { message: err.message, stack: err.stack });
    logErrorToFirebase({ source: 'uncaughtException', type: ERROR_TYPES.UNKNOWN, message: err.message, stack: err.stack, critical: true, telegramId: null }).catch(() => {});
    if (bot && ADMIN_ID) {
      bot.telegram.sendMessage(ADMIN_ID, `🔥 *CRASH — uncaughtException*\n\n\`\`\`\n${err.message.slice(0, 600)}\n\`\`\``, { parse_mode: 'Markdown' }).catch(() => {});
    }
  });

  process.on('unhandledRejection', (reason) => {
    const message = reason instanceof Error ? reason.message : String(reason);
    logger.error('[error.handler] unhandledRejection', { message });
    logErrorToFirebase({ source: 'unhandledRejection', type: ERROR_TYPES.UNKNOWN, message, critical: false, telegramId: null }).catch(() => {});
  });

  logger.info('[error.handler] Handler erreurs global enregistré ✅');
}

// ─────────────────────────────────────────────
// EXPORTS
// ─────────────────────────────────────────────

module.exports = {
  registerErrorHandler,
  handleError,
  classifyError,
  logErrorToFirebase,
  notifyAdmin,
  ERROR_TYPES,
  BINANCE_ERROR_CODES
};