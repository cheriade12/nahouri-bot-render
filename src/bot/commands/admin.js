'use strict';

const logger = require('../../utils/logger');
const db = require('../../storage/database');
const { isAdminId, isValidTelegramId } = require('../guards');
const { show, kb, mdEscape } = require('../ui');

const pending = new Map(); // adminId -> { text, at }
const PENDING_TTL_MS = 5 * 60 * 1000;
const MAX_BROADCAST = 3500;

const menu = () => kb([
  [{ text: '📊 Stats', callback_data: 'admin_stats' }, { text: '👥 Derniers inscrits', callback_data: 'admin_users' }],
  [{ text: "🚨 Arrêt d'urgence global", callback_data: 'admin_kill' }],
  [{ text: '🏠 Menu', callback_data: 'main_menu' }],
]);

async function audit(adminId, action, detail = {}) {
  try { await db.docAdd('audit', { adminId: String(adminId), action, detail, at: Date.now() }); }
  catch (e) { logger.error(`[Admin] audit impossible : ${e.message}`); }
}

async function adminCommand(ctx) {
  if (!isAdminId(ctx.from && ctx.from.id)) return ctx.reply('Commande inconnue.');
  return show(ctx,
    '🔐 *Administration*\n\nCommandes : `/admin_block ID`, `/admin_unblock ID`, `/admin_broadcast message`',
    menu());
}

async function handleAdminCallback(ctx) {
  ctx.answerCbQuery().catch(() => {});
  const adminId = ctx.from && ctx.from.id;
  if (!isAdminId(adminId)) return;
  const data = ctx.callbackQuery.data;

  if (data === 'admin_main') return adminCommand(ctx);

  if (data === 'admin_stats') {
    const s = await db.getAdminStats();
    const pc = s.planCounts || {};
    return show(ctx,
      '📊 *Statistiques*\n\n' +
      `👥 Utilisateurs : *${s.totalUsers || 0}*\n` +
      `🤖 Trading actif : *${s.activeTrading || 0}*\n` +
      `📦 Trades : *${s.totalTrades || 0}*\n\n` +
      `Plans — gratuit ${pc.gratuit || 0} · standard ${pc.standard || 0} · vip ${pc.vip || 0} · haute gamme ${pc.haute_gamme || 0}`,
      menu());
  }

  if (data === 'admin_users') {
    const users = await db.listUsers({ limit: 10 });
    const lines = users.map((u) => `• \`${u.telegramId}\` · ${u.plan} · ${mdEscape(u.firstName || '-')}`).join('\n') || '_Aucun utilisateur._';
    return show(ctx, `👥 *10 derniers inscrits*\n\n${lines}`, menu());
  }

  if (data === 'admin_kill') {
    return show(ctx, "🚨 *Arrêt d'urgence global*\n\nCela désactive le trading de *tous* les utilisateurs. Confirmer ?",
      kb([[{ text: '✅ Oui, tout arrêter', callback_data: 'admin_kill_confirm' }, { text: '❌ Annuler', callback_data: 'admin_main' }]]));
  }
  if (data === 'admin_kill_confirm') {
    const { error, count } = await db.getClient().from('users')
      .update({ trading_enabled: false, trading_active: false }, { count: 'exact' })
      .neq('telegram_id', '');
    if (error) throw error;
    await audit(adminId, 'kill_switch_global', { affected: count });
    logger.warn(`[Admin] Arrêt d'urgence global | affectés=${count}`);
    return show(ctx, `🚨 Trading désactivé pour *${count || 0}* utilisateur(s).`, menu());
  }

  if (data === 'admin_bc_cancel') { pending.delete(String(adminId)); return show(ctx, 'Envoi annulé.', menu()); }
  if (data === 'admin_bc_confirm') {
    const p = pending.get(String(adminId));
    pending.delete(String(adminId));
    if (!p || Date.now() - p.at > PENDING_TTL_MS) return show(ctx, 'Aperçu expiré. Recommence avec /admin_broadcast.', menu());
    const users = (await db.listUsers({ limit: 5000 })).filter((u) => u.telegramId && !u.isBlocked);
    let sent = 0; let failed = 0;
    for (const u of users) {
      try { await ctx.telegram.sendMessage(u.telegramId, p.text); sent += 1; } catch (_) { failed += 1; }
      await new Promise((r) => setTimeout(r, 50));
    }
    await audit(adminId, 'broadcast', { sent, failed, preview: p.text.slice(0, 200) });
    return show(ctx, `📡 Envoi terminé : ${sent} envoyé(s), ${failed} échec(s).`, menu());
  }
}

async function blockCommand(ctx, block) {
  const adminId = ctx.from && ctx.from.id;
  if (!isAdminId(adminId)) return ctx.reply('Commande inconnue.');
  const target = (ctx.message.text.split(/\s+/)[1] || '').trim();
  if (!isValidTelegramId(target)) return ctx.reply('Usage : /admin_block 123456789');
  if (String(adminId) === target) return ctx.reply("Tu ne peux pas te bloquer toi-même.");
  const u = await db.getUser(target, { includeSecrets: false });
  if (!u) return ctx.reply('Utilisateur introuvable.');
  await db.updateUser(target, block ? { isBlocked: true, tradingEnabled: false, tradingActive: false } : { isBlocked: false });
  await audit(adminId, block ? 'block' : 'unblock', { target });
  return ctx.reply(block ? `🚫 ${target} bloqué.` : `✅ ${target} débloqué.`);
}

async function broadcastCommand(ctx) {
  const adminId = ctx.from && ctx.from.id;
  if (!isAdminId(adminId)) return ctx.reply('Commande inconnue.');
  const text = ctx.message.text.replace(/^\/admin_broadcast(@\w+)?\s*/i, '').trim();
  if (!text || text.length > MAX_BROADCAST) return ctx.reply(`Usage : /admin_broadcast ton message (max ${MAX_BROADCAST} caractères)`);
  pending.set(String(adminId), { text, at: Date.now() });
  return ctx.reply(`📡 Aperçu (envoi à tous les utilisateurs non bloqués) :\n\n${text}`,
    kb([[{ text: '✅ Envoyer', callback_data: 'admin_bc_confirm' }, { text: '❌ Annuler', callback_data: 'admin_bc_cancel' }]]));
}

module.exports = { adminCommand, handleAdminCallback, blockCommand, broadcastCommand };