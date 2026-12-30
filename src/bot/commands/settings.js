'use strict';

const logger = require('../../utils/logger');
const db = require('../../storage/database');
const crypto = require('../../utils/crypto-utils');
const { show, kb, MENU_BTN, mdEscape } = require('../ui');
const { planOrDefault } = require('../../config/plans');
const { plansCommand } = require('./plans');

const KEY_RE = /^[A-Za-z0-9]{40,80}$/;

async function settingsCommand(ctx) {
  const user = await db.getUser(String(ctx.from.id), { includeSecrets: false });
  if (!user) return show(ctx, 'Tape /start pour créer ton compte.', kb([MENU_BTN]));
  const connected = user.binanceConnected === true;
  const text =
    '⚙️ *Paramètres*\n\n' +
    `👤 ${mdEscape(user.displayName || user.firstName || 'Trader')}\n` +
    `🏷️ Plan : ${planOrDefault(user.plan).label}\n` +
    `🔗 Binance : ${connected ? '✅ clés enregistrées (chiffrées)' : '❌ non connecté'}\n` +
    '🔒 Trading réel : verrouillé (mise à niveau sécurité)';
  return show(ctx, text, kb([
    connected
      ? [{ text: '🔑 Modifier les clés', callback_data: 'add_api' }, { text: '🔌 Déconnecter', callback_data: 'remove_api' }]
      : [{ text: '🔑 Connecter Binance', callback_data: 'add_api' }],
    [{ text: '💎 Plans', callback_data: 'plans' }, { text: '🔒 Sécurité', callback_data: 'settings_security' }],
    [{ text: '🌐 Langue', callback_data: 'language' }],
    MENU_BTN,
  ]));
}

async function startKeyConnect(ctx) {
  const id = String(ctx.from.id);
  if (!crypto.isConfigured()) {
    return show(ctx, '⚠️ Le chiffrement n\'est pas configuré sur ce serveur : connexion impossible pour des raisons de sécurité.', kb([MENU_BTN]));
  }
  await db.updateUser(id, { state: 'WAITING_API_KEY', tempApiKey: null });
  const text =
    '🔑 *Connexion Binance — étape 1/2*\n\n' +
    '1. binance.com → ton profil → *Gestion API*\n' +
    '2. *Créer une API* → générée par le système\n' +
    '3. Active *uniquement la lecture* pour l\'instant (le trading réel est verrouillé)\n' +
    '4. ❌ N\'active JAMAIS « Permettre les retraits »\n' +
    '5. Si possible, restreins l\'accès à une adresse IP\n\n' +
    'Envoie maintenant ta *clé API*. Ton message sera supprimé automatiquement.\n' +
    '_Envoie /cancel pour annuler._';
  return show(ctx, text, kb([[{ text: '❌ Annuler', callback_data: 'settings_cancel' }]]));
}

async function handleKeyInput(ctx, text, state) {
  const id = String(ctx.from.id);
  try { await ctx.deleteMessage(); } catch (_) { /* message déjà supprimé ou trop ancien */ }
  const value = String(text || '').trim();

  if (!KEY_RE.test(value)) {
    return ctx.reply('❌ Format invalide (40 à 80 caractères, lettres et chiffres). Réessaie, ou envoie /cancel.');
  }
  if (!crypto.isConfigured()) {
    await db.updateUser(id, { state: null, tempApiKey: null });
    return ctx.reply('⚠️ Chiffrement non configuré : connexion impossible.');
  }

  if (state === 'WAITING_API_KEY') {
    const enc = crypto.encryptKey(value);
    if (!enc) return ctx.reply('⚠️ Erreur de chiffrement. Réessaie plus tard.');
    await db.updateUser(id, { tempApiKey: enc, state: 'WAITING_SECRET_KEY' });
    return ctx.reply('✅ Clé API reçue (message supprimé).\n\n🔑 Étape 2/2 : envoie maintenant ta *clé secrète*.', { parse_mode: 'Markdown' });
  }

  const user = await db.getUser(id, { includeSecrets: false });
  const apiKey = crypto.decryptKey(user && user.tempApiKey);
  if (!apiKey) {
    await db.updateUser(id, { state: null, tempApiKey: null });
    return ctx.reply('⚠️ Session expirée. Recommence depuis ⚙️ Paramètres.');
  }
  const saved = await db.saveBinanceKeys(id, apiKey, value);
  if (!saved) {
    await db.updateUser(id, { state: null, tempApiKey: null });
    return ctx.reply('⚠️ Enregistrement impossible. Réessaie plus tard.');
  }
  await db.updateUser(id, { tempApiKey: null, state: null, binanceConnected: true, keysVerified: false });
  logger.info(`[Settings] Clés enregistrées | user=${id}`);
  return ctx.reply(
    '🎉 *Clés enregistrées et chiffrées.*\n\n' +
    '🔒 Le trading réel reste verrouillé.\n' +
    '🔎 Les permissions de ta clé seront vérifiées automatiquement avant toute activation.',
    { parse_mode: 'Markdown' }
  );
}

async function handleSettingsCallback(ctx) {
  const id = String(ctx.from.id);
  const data = ctx.callbackQuery ? ctx.callbackQuery.data : '';

  if (data === 'add_api' || data === 'connect_binance_start' || data === 'settings_api') return startKeyConnect(ctx);
  if (data === 'settings_cancel') { await db.updateUser(id, { state: null, tempApiKey: null }); return settingsCommand(ctx); }
  if (data === 'guide_binance_api') return startKeyConnect(ctx);

  if (data === 'remove_api') {
    return show(ctx, '🔌 *Déconnecter Binance ?*\n\nTes clés enregistrées seront supprimées.',
      kb([[{ text: '✅ Oui, supprimer', callback_data: 'confirm_remove_api' }, { text: '❌ Annuler', callback_data: 'settings' }]]));
  }
  if (data === 'confirm_remove_api') {
    await db.updateUser(id, {
      binanceApiKey: null, binanceSecretKey: null, tempApiKey: null, state: null,
      binanceConnected: false, tradingEnabled: false, tradingActive: false,
    });
    return show(ctx, '✅ Binance déconnecté. Tes clés ont été supprimées.', kb([MENU_BTN]));
  }
  if (data === 'settings_security') {
    return show(ctx,
      '🔒 *Sécurité*\n\n' +
      "• Tes clés sont chiffrées (AES-256-GCM) avant d'être stockées.\n" +
      '• Ton message contenant la clé est supprimé automatiquement.\n' +
      "• Le bot ne doit JAMAIS avoir le droit de retrait : ne l'active pas.\n" +
      '• Active la double authentification (2FA) sur ton compte Binance.\n' +
      '• Une vérification automatique des permissions sera ajoutée avec le moteur.',
      kb([[{ text: '⚙️ Paramètres', callback_data: 'settings' }], MENU_BTN]));
  }
  if (data === 'language' || data.startsWith('set_lang_')) {
    return show(ctx, "🌐 *Langue*\n\nFrançais uniquement pour l'instant. L'anglais arrive bientôt.", kb([[{ text: '⚙️ Paramètres', callback_data: 'settings' }], MENU_BTN]));
  }
  if (data === 'settings_upgrade') return plansCommand(ctx);
  return settingsCommand(ctx);
}

module.exports = { settingsCommand, handleSettingsCallback, handleKeyInput };