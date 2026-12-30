'use strict';

/**
 * src/storage/database.js
 * Nahouri Bot v9.0 — Supabase (PostgreSQL)
 * Remplace Firebase Firestore. API publique conservée : mêmes fonctions,
 * mêmes objets camelCase, timestamps en millisecondes.
 * Accès SERVEUR uniquement (SUPABASE_SERVICE_ROLE_KEY) — jamais côté navigateur.
 */

const { createClient } = require('@supabase/supabase-js');
const logger = require('../utils/logger');

let client      = null;
let isConnected = false;

function initSupabase() {
  if (client) return client;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    const missing = [!url && 'SUPABASE_URL', !key && 'SUPABASE_SERVICE_ROLE_KEY'].filter(Boolean).join(', ');
    logger.error(`❌ Variables Supabase manquantes : ${missing}`);
    return null;
  }
  client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return client;
}

const _sb = () => initSupabase();
const getClient = () => initSupabase();
const isDatabaseConnected = () => isConnected;

// Compat : l'ancien code appelait db.collection(...). Échec explicite plutôt que silencieux.
const db = new Proxy({}, {
  get(_, prop) {
    if (prop === 'then') return undefined;
    throw new Error(`db.${String(prop)} n'existe plus (Firestore supprimé) — utiliser les fonctions de storage/database.js`);
  },
});

async function connectDatabase() {
  const sb = _sb();
  if (!sb) { isConnected = false; return false; }
  try {
    const { error } = await sb.from('users').select('telegram_id', { head: true, count: 'exact' }).limit(1);
    if (error) throw error;
    isConnected = true;
    logger.info('✅ Supabase PostgreSQL connectée');
  } catch (e) {
    isConnected = false;
    logger.error(`❌ Supabase connectDatabase: ${e.message}`);
  }
  return isConnected;
}

async function disconnectDatabase() {
  isConnected = false;
  client      = null;
  logger.info('🔌 Supabase déconnectée');
}

// ─── UTILITAIRES ──────────────────────────────────────────────────────────────

const _uniqueId = () => `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

function toIso(v) {
  if (v === null || v === undefined || v === '') return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
function toMs(v) {
  if (v === null || v === undefined) return null;
  const t = new Date(v).getTime();
  return Number.isNaN(t) ? null : t;
}
function _startOfMonth() {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), 1).getTime();
}

// Remplace admin.firestore.FieldValue.increment(n)
const increment = (n = 1) => ({ __inc: Number(n) });
const isInc = (v) => v !== null && typeof v === 'object' && Object.prototype.hasOwnProperty.call(v, '__inc');

// ─── MAPPING DOCUMENT (camelCase) <-> LIGNE SQL ───────────────────────────────

const TS_STD = { createdAt: 'created_at', updatedAt: 'updated_at' };

const SPECS = {
  trades: {
    table: 'trades', pk: 'id', order: { col: 'opened_at', asc: false },
    cols: {
      userId: 'user_telegram_id', telegramId: 'user_telegram_id',
      symbol: 'symbol', side: 'side', strategy: 'strategy', amount: 'amount',
      entryPrice: 'entry_price', closePrice: 'close_price', stopLoss: 'stop_loss', takeProfit: 'take_profit',
      pnlUsdt: 'pnl_usdt', pnlPct: 'pnl_pct', commission: 'commission', netPnl: 'net_pnl',
      status: 'status', orderId: 'order_id',
    },
    ts:    { ...TS_STD, openedAt: 'opened_at', closedAt: 'closed_at' },
    num:   ['amount', 'entry_price', 'close_price', 'stop_loss', 'take_profit', 'pnl_usdt', 'pnl_pct', 'commission', 'net_pnl'],
    str:   ['user_telegram_id', 'order_id', 'symbol', 'side', 'strategy', 'status'],
    alias: { pnl: 'pnlUsdt' },
  },
  commissions: {
    table: 'commissions', pk: 'id', order: { col: 'created_at', asc: false },
    cols: { userId: 'user_telegram_id', telegramId: 'user_telegram_id', status: 'status', commissionAmount: 'commission_amount', tradeId: 'trade_id' },
    ts:   { ...TS_STD, timestamp: 'created_at' },
    num:  ['commission_amount'],
    str:  ['user_telegram_id', 'status', 'trade_id'],
  },
  payments: {
    table: 'payments', pk: 'id', order: { col: 'created_at', asc: false },
    cols: { userId: 'user_telegram_id', telegramId: 'user_telegram_id', status: 'status', plan: 'plan', type: 'type', provider: 'provider', amount: 'amount', currency: 'currency' },
    ts:   { ...TS_STD },
    num:  ['amount'],
    str:  ['user_telegram_id', 'status', 'plan', 'type', 'provider', 'currency'],
  },
  withdrawals: {
    table: 'withdrawals', pk: 'id', order: { col: 'created_at', asc: false },
    cols: { userId: 'user_telegram_id', telegramId: 'user_telegram_id', status: 'status', amount: 'amount', fee: 'fee', commission: 'commission', netAmount: 'net_amount' },
    ts:   { ...TS_STD },
    num:  ['amount', 'fee', 'commission', 'net_amount'],
    str:  ['user_telegram_id', 'status'],
  },
  referrals_v2: {
    table: 'referrals_v2', pk: 'id', order: { col: 'created_at', asc: false },
    cols: { referrerId: 'referrer_id', referredId: 'referred_id', level: 'level', commissionEarned: 'commission_earned' },
    ts:   { ...TS_STD },
    num:  ['level', 'commission_earned'],
    str:  ['referrer_id', 'referred_id'],
  },
  affiliate_stats: {
    table: 'affiliate_stats', pk: 'telegram_id', order: { col: 'updated_at', asc: false },
    cols: { pendingPayout: 'pending_payout', totalEarned: 'total_earned', level1Count: 'level1_count', level2Count: 'level2_count' },
    ts:   { ...TS_STD },
    num:  ['pending_payout', 'total_earned', 'level1_count', 'level2_count'],
  },
  tournament_rankings: {
    table: 'tournament_rankings', pk: 'id', order: { col: 'rank', asc: true },
    cols: { week: 'week', rank: 'rank' },
    ts:   { ...TS_STD },
    num:  ['rank'],
    str:  ['week'],
  },
  error_logs: {
    table: 'error_logs', pk: 'id', order: { col: 'created_at', asc: false },
    cols: { source: 'source', type: 'type', telegramId: 'telegram_id', message: 'message', stack: 'stack', adminDetails: 'admin_details', critical: 'critical', updateType: 'update_type' },
    ts:   { createdAt: 'created_at' },
    str:  ['source', 'type', 'telegram_id', 'message', 'stack', 'admin_details', 'update_type'],
  },
};

function _coerce(spec, col, v) {
  if (spec.num && spec.num.includes(col)) { const n = Number(v); return Number.isFinite(n) ? n : undefined; }
  if (spec.str && spec.str.includes(col)) return String(v);
  return v;
}

/** document camelCase -> ligne SQL (champs non promus -> colonne `data`). Les null sont ignorés. */
function docToRow(spec, id, rawDoc) {
  const doc = { ...rawDoc };
  for (const [from, to] of Object.entries(spec.alias || {})) {
    if (doc[from] !== undefined && doc[from] !== null) {
      if (doc[to] === undefined || doc[to] === null) doc[to] = doc[from];
      delete doc[from];
    }
  }
  const row  = {};
  const data = {};
  if (id !== undefined && id !== null) row[spec.pk] = String(id);

  for (const [k, v] of Object.entries(doc)) {
    if (v === undefined || k === 'id') continue;

    const tsCol = spec.ts[k];
    if (tsCol) {
      const iso = toIso(v);
      if (iso === null) { if (v !== null) data[k] = v; continue; }
      if (row[tsCol] !== undefined && row[tsCol] !== iso) data[k] = v; else row[tsCol] = iso;
      continue;
    }

    const col = spec.cols[k];
    if (col) {
      if (v === null) continue;
      const cv = _coerce(spec, col, v);
      if (cv === undefined) { data[k] = v; continue; }
      if (row[col] !== undefined && String(row[col]) !== String(cv)) data[k] = v; else row[col] = cv;
      continue;
    }
    data[k] = v;
  }
  row.data = data;
  return row;
}

/** ligne SQL -> document camelCase (timestamps en ms, numériques en Number) */
function rowToDoc(spec, row) {
  if (!row) return null;
  const doc = { ...(row.data || {}) };
  doc.id = row[spec.pk];
  for (const [k, col] of Object.entries(spec.cols)) {
    if (row[col] === undefined || row[col] === null) continue;
    doc[k] = spec.num && spec.num.includes(col) ? Number(row[col]) : row[col];
  }
  for (const [k, col] of Object.entries(spec.ts)) {
    if (row[col]) doc[k] = toMs(row[col]);
  }
  for (const [from, to] of Object.entries(spec.alias || {})) {
    if (doc[to] !== undefined) doc[from] = doc[to];
  }
  return doc;
}

async function _insertRow(spec, id, doc) {
  const sb = _sb();
  if (!sb) return null;
  const { data, error } = await sb.from(spec.table).insert(docToRow(spec, id, doc)).select().single();
  if (error) throw error;
  return rowToDoc(spec, data);
}

async function _updateRow(spec, id, patch) {
  const sb = _sb();
  if (!sb) return null;
  const { data: extra, ...cols } = docToRow(spec, id, patch);
  delete cols[spec.pk];
  cols.updated_at = new Date().toISOString();
  const { data: res, error } = await sb.from(spec.table).update(cols).eq(spec.pk, String(id)).select(spec.pk);
  if (error) throw error;
  if (!res || res.length === 0) return null;
  if (extra && Object.keys(extra).length) {
    const r = await sb.rpc('row_data_merge', { p_table: spec.table, p_id: String(id), p_patch: extra });
    if (r.error) throw r.error;
  }
  return true;
}

async function _selectRows(spec, build) {
  const sb = _sb();
  if (!sb) return [];
  const { data, error } = await build(sb.from(spec.table).select('*'));
  if (error) throw error;
  return (data || []).map(r => rowToDoc(spec, r));
}

// ─── UTILISATEURS ─────────────────────────────────────────────────────────────

const USER_COLS = {
  plan: 'plan', isBlocked: 'is_blocked', tradingEnabled: 'trading_enabled', tradingActive: 'trading_active',
};

function splitUserPatch(patch = {}) {
  const cols = {}, data = {}, inc = {}, cred = {};
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined || k === 'telegramId' || k === 'id') continue;
    if (isInc(v))                 { inc[k] = v.__inc; continue; }
    if (USER_COLS[k])             { cols[USER_COLS[k]] = v; continue; }
    if (k === 'binanceApiKey')    { cred.api_key_enc = v; continue; }
    if (k === 'binanceSecretKey') { cred.secret_key_enc = v; continue; }
    data[k] = v;
  }
  return { cols, data, inc, cred };
}

const _cred = (row) => {
  const c = row.exchange_credentials;
  return Array.isArray(c) ? c[0] : c;
};

function userRowToDoc(row, includeSecrets) {
  if (!row) return null;
  const doc = {
    ...(row.data || {}),
    telegramId:     row.telegram_id,
    plan:           row.plan,
    isBlocked:      row.is_blocked,
    tradingEnabled: row.trading_enabled,
    tradingActive:  row.trading_active,
  };
  if (includeSecrets) {
    const c = _cred(row);
    doc.binanceApiKey    = (c && c.api_key_enc)    || null;
    doc.binanceSecretKey = (c && c.secret_key_enc) || null;
  }
  return doc;
}

async function countUsers() {
  const sb = _sb();
  if (!sb) return 0;
  try {
    const { count, error } = await sb.from('users').select('*', { count: 'exact', head: true });
    if (error) throw error;
    return count || 0;
  } catch (e) {
    logger.error(`[DB] countUsers: ${e.message}`);
    return 0;
  }
}

/** includeSecrets=true par défaut (compat moteur). Passer { includeSecrets:false } pour toute réponse API/admin. */
async function getUser(telegramId, opts = {}) {
  const sb = _sb();
  if (!sb) return null;
  const includeSecrets = opts.includeSecrets !== false;
  try {
    const sel = includeSecrets ? '*, exchange_credentials(api_key_enc, secret_key_enc)' : '*';
    const { data, error } = await sb.from('users').select(sel).eq('telegram_id', String(telegramId)).maybeSingle();
    if (error) throw error;
    return userRowToDoc(data, includeSecrets);
  } catch (e) {
    logger.error(`[DB] getUser: ${e.message}`);
    return null;
  }
}

async function updateUser(telegramId, patch) {
  const sb = _sb();
  if (!sb) return null;
  try {
    const { cols, data, inc, cred } = splitUserPatch({ ...patch, updatedAt: Date.now() });
    const { error } = await sb.rpc('user_apply', {
      p_tid: String(telegramId), p_cols: cols, p_data: data, p_inc: inc, p_cred: cred,
    });
    if (error) throw error;
    return await getUser(telegramId);
  } catch (e) {
    logger.error(`[DB] updateUser: ${e.message}`);
    return null;
  }
}

async function createUser(telegramId, data) {
  const sb = _sb();
  if (!sb) return null;
  try {
    const existing = await getUser(telegramId);
    if (existing) return existing;
    const userData = {
      telegramId:       String(telegramId),
      plan:             'gratuit',
      language:         'fr',
      isActive:         false,
      isBlocked:        false,
      tradingEnabled:   false,
      tradingActive:    false,
      binanceConnected: false,
      tradingStrategy:  'dca',
      tradeAmount:      10,
      stopLoss:         5,
      takeProfit:       10,
      tradingPairs:     ['BTC/USDT', 'ETH/USDT'],
      totalTrades:      0,
      winningTrades:    0,
      losingTrades:     0,
      totalProfit:      0,
      totalLoss:        0,
      commissionPaid:   0,
      onboardingStep:   'prenom',
      onboardingDone:   false,
      state:            'WAITING_FIRST_NAME',
      demoMode:         false,
      referredBy:       null,
      affiliateEarned:  0,
      insuranceActive:  false,
      poolId:           null,
      createdAt:        Date.now(),
      updatedAt:        Date.now(),
      ...data,
    };
    const { cols, data: extra, inc, cred } = splitUserPatch(userData);
    const { error } = await sb.rpc('user_apply', {
      p_tid: String(telegramId), p_cols: cols, p_data: extra, p_inc: inc, p_cred: cred,
    });
    if (error) throw error;
    logger.info(`[DB] 👤 Nouvel utilisateur créé : ${telegramId}`);
    return await getUser(telegramId);
  } catch (e) {
    logger.error(`[DB] createUser: ${e.message}`);
    return null;
  }
}

async function deleteUser(telegramId) {
  const sb = _sb();
  if (!sb) return null;
  try {
    const { error } = await sb.from('users').delete().eq('telegram_id', String(telegramId));
    if (error) throw error;
    return true;
  } catch (e) {
    logger.error(`[DB] deleteUser: ${e.message}`);
    return null;
  }
}

async function saveBinanceKeys(telegramId, apiKey, secretKey) {
  const { encryptKey } = require('../utils/crypto-utils');
  const encryptedApiKey    = encryptKey(apiKey);
  const encryptedSecretKey = encryptKey(secretKey);
  if (!encryptedApiKey || !encryptedSecretKey) {
    logger.error('[DB] saveBinanceKeys: échec chiffrement, ENCRYPTION_KEY invalide');
    return null;
  }
  return updateUser(telegramId, { binanceApiKey: encryptedApiKey, binanceSecretKey: encryptedSecretKey });
}

async function updateUserTradingConfig(telegramId, config) {
  return updateUser(telegramId, config);
}

async function incrementUser(telegramId, fields) {
  const patch = {};
  for (const [k, n] of Object.entries(fields)) patch[k] = increment(n);
  return updateUser(telegramId, patch);
}

/** Utilisateurs avec trading activé, non bloqués, clés présentes (moteur). */
async function getActiveTradingUsers() {
  const sb = _sb();
  if (!sb) return [];
  try {
    const { data, error } = await sb.from('users')
      .select('*, exchange_credentials!inner(api_key_enc, secret_key_enc)')
      .eq('trading_enabled', true)
      .eq('is_blocked', false);
    if (error) throw error;
    return (data || []).map(r => userRowToDoc(r, true)).filter(u => u.binanceApiKey && u.binanceSecretKey);
  } catch (e) {
    logger.error(`[DB] getActiveTradingUsers: ${e.message}`);
    return [];
  }
}

async function getEngineCounts() {
  const sb = _sb();
  if (!sb) return { totalUsers: 0, tradingEnabled: 0, binanceConnected: 0 };
  const head = { count: 'exact', head: true };
  const [a, b, c] = await Promise.all([
    sb.from('users').select('*', head),
    sb.from('users').select('*', head).eq('trading_enabled', true),
    sb.from('users').select('*', head).eq('trading_enabled', true).eq('is_blocked', false),
  ]);
  return { totalUsers: a.count || 0, tradingEnabled: b.count || 0, binanceConnected: c.count || 0 };
}

/** Liste sans secrets (admin / broadcast). target = 'all' ou nom de plan. */
async function listUsers({ target = 'all', limit = 5000 } = {}) {
  const sb = _sb();
  if (!sb) return [];
  try {
    let q = sb.from('users').select('*').order('created_at', { ascending: false }).limit(limit);
    if (target && target !== 'all') q = q.eq('plan', target);
    const { data, error } = await q;
    if (error) throw error;
    return (data || []).map(r => userRowToDoc(r, false));
  } catch (e) {
    logger.error(`[DB] listUsers: ${e.message}`);
    return [];
  }
}

// ─── STATS UTILISATEUR ────────────────────────────────────────────────────────

function _emptyStats() {
  return {
    monthlyGain: 0, commissionPaid: 0, monthlyCommission: 0,
    totalTrades: 0, winningTrades: 0, losingTrades: 0,
    winRate: 0,     totalProfit:   0, totalLoss: 0, netProfit: 0,
  };
}

async function getUserStats(telegramId) {
  const sb = _sb();
  if (!sb) return _emptyStats();
  try {
    const user = await getUser(telegramId, { includeSecrets: false });
    if (!user) return _emptyStats();
    const { data: rows, error } = await sb.from('trades')
      .select('pnl_usdt, commission')
      .eq('status', 'closed')
      .eq('user_telegram_id', String(telegramId))
      .gte('closed_at', new Date(_startOfMonth()).toISOString());
    if (error) throw error;

    let monthlyProfit = 0, monthlyLoss = 0, monthlyComm = 0;
    for (const t of rows || []) {
      const pnl = Number(t.pnl_usdt) || 0;
      if (pnl >= 0) monthlyProfit += pnl; else monthlyLoss += Math.abs(pnl);
      monthlyComm += Number(t.commission) || 0;
    }
    const monthlyGain = monthlyProfit - monthlyLoss;
    const winRate = user.totalTrades > 0 ? ((user.winningTrades / user.totalTrades) * 100).toFixed(1) : 0;
    const netProfit = (user.totalProfit || 0) - (user.totalLoss || 0);
    return {
      monthlyGain, commissionPaid: user.commissionPaid || 0,
      monthlyCommission: monthlyComm, totalTrades: user.totalTrades || 0,
      winningTrades: user.winningTrades || 0, losingTrades: user.losingTrades || 0,
      winRate, totalProfit: user.totalProfit || 0,
      totalLoss: user.totalLoss || 0, netProfit,
    };
  } catch (e) {
    logger.error(`[DB] getUserStats: ${e.message}`);
    return _emptyStats();
  }
}

// ─── TRADES ───────────────────────────────────────────────────────────────────

async function saveTrade(tradeData) {
  try {
    const userId = tradeData.userId || tradeData.telegramId;
    if (!userId) { logger.error('[DB] saveTrade: userId manquant'); return null; }
    const id = _uniqueId();
    return await _insertRow(SPECS.trades, id, {
      ...tradeData, userId: String(userId), openedAt: Date.now(), status: 'open',
    });
  } catch (e) {
    logger.error(`[DB] saveTrade: ${e.message}`);
    return null;
  }
}

async function closeTrade(telegramId, tradeId, closeData) {
  try {
    return await _updateRow(SPECS.trades, tradeId, { status: 'closed', closedAt: Date.now(), ...closeData });
  } catch (e) {
    logger.error(`[DB] closeTrade: ${e.message}`);
    return null;
  }
}

async function getTrade(tradeId) {
  try {
    const rows = await _selectRows(SPECS.trades, q => q.eq('id', String(tradeId)).limit(1));
    return rows[0] || null;
  } catch (e) {
    logger.error(`[DB] getTrade: ${e.message}`);
    return null;
  }
}

async function getOpenTrades(telegramId) {
  try {
    return await _selectRows(SPECS.trades, q => q.eq('user_telegram_id', String(telegramId)).eq('status', 'open'));
  } catch (e) {
    logger.error(`[DB] getOpenTrades: ${e.message}`);
    return [];
  }
}

async function getOpenTradesForUser(telegramId) { return getOpenTrades(telegramId); }

async function getTradeHistory(telegramId, limit = 10) {
  try {
    return await _selectRows(SPECS.trades, q => q
      .eq('user_telegram_id', String(telegramId)).eq('status', 'closed')
      .order('closed_at', { ascending: false }).limit(limit));
  } catch (e) {
    logger.error(`[DB] getTradeHistory: ${e.message}`);
    return [];
  }
}

async function getAllClosedTrades(telegramId) {
  try {
    return await _selectRows(SPECS.trades, q => q
      .eq('user_telegram_id', String(telegramId)).eq('status', 'closed')
      .order('closed_at', { ascending: false }));
  } catch (e) {
    logger.error(`[DB] getAllClosedTrades: ${e.message}`);
    return [];
  }
}

async function updateTradeCommission(tradeId, commission) {
  try {
    return await _updateRow(SPECS.trades, tradeId, { commission, commissionUpdatedAt: Date.now() });
  } catch (e) {
    logger.error(`[DB] updateTradeCommission: ${e.message}`);
    return null;
  }
}

// ─── COMMISSIONS ──────────────────────────────────────────────────────────────

async function saveCommission(commissionData) {
  try {
    return await _insertRow(SPECS.commissions, _uniqueId(), {
      ...commissionData,
      userId:    String(commissionData.userId),
      timestamp: Date.now(),
      status:    commissionData.status || 'pending',
    });
  } catch (e) {
    logger.error(`[DB] saveCommission: ${e.message}`);
    return null;
  }
}

async function getUnpaidCommissions() {
  try {
    return await _selectRows(SPECS.commissions, q => q.neq('status', 'paid'));
  } catch (e) {
    logger.error(`[DB] getUnpaidCommissions: ${e.message}`);
    return [];
  }
}

async function getCommissionsByPeriod(days = 30) {
  try {
    const since = new Date(Date.now() - days * 86400000).toISOString();
    return await _selectRows(SPECS.commissions, q => q.gte('created_at', since).order('created_at', { ascending: false }));
  } catch (e) {
    logger.error(`[DB] getCommissionsByPeriod: ${e.message}`);
    return [];
  }
}

// ─── ABONNEMENTS / PAIEMENTS ──────────────────────────────────────────────────

async function saveSubscription(subData) {
  try {
    return await _insertRow(SPECS.payments, _uniqueId(), {
      ...subData, userId: String(subData.userId), createdAt: Date.now(), status: 'pending',
    });
  } catch (e) {
    logger.error(`[DB] saveSubscription: ${e.message}`);
    return null;
  }
}

async function getPendingSubscriptions() {
  try {
    return await _selectRows(SPECS.payments, q => q.eq('status', 'pending').order('created_at', { ascending: false }));
  } catch (e) {
    logger.error(`[DB] getPendingSubscriptions: ${e.message}`);
    return [];
  }
}

async function approveSubscription(userId, plan, durationDays = 30) {
  const expiresAt = Date.now() + durationDays * 86400000;
  return updateUser(userId, {
    plan,
    subscriptionActive:    true,
    subscriptionStartedAt: Date.now(),
    subscriptionExpiresAt: expiresAt,
  });
}

// ─── RETRAITS ─────────────────────────────────────────────────────────────────

async function saveWithdrawal(withdrawalData) {
  try {
    return await _insertRow(SPECS.withdrawals, _uniqueId(), {
      ...withdrawalData,
      telegramId: String(withdrawalData.telegramId),
      createdAt:  Date.now(),
      status:     'pending',
      fee:        parseFloat(process.env.WITHDRAWAL_FEE_USDT) || 1,
    });
  } catch (e) {
    logger.error(`[DB] saveWithdrawal: ${e.message}`);
    return null;
  }
}

async function updateWithdrawal(withdrawalId, data) {
  try {
    return await _updateRow(SPECS.withdrawals, withdrawalId, data);
  } catch (e) {
    logger.error(`[DB] updateWithdrawal: ${e.message}`);
    return null;
  }
}

async function getPendingWithdrawals() {
  try {
    return await _selectRows(SPECS.withdrawals, q => q.eq('status', 'pending').order('created_at', { ascending: false }));
  } catch (e) {
    logger.error(`[DB] getPendingWithdrawals: ${e.message}`);
    return [];
  }
}

// ─── AFFILIATION ──────────────────────────────────────────────────────────────

async function saveReferral(referrerId, referredId, level) {
  try {
    return await _insertRow(SPECS.referrals_v2, _uniqueId(), {
      referrerId: String(referrerId), referredId: String(referredId),
      level, commissionEarned: 0, createdAt: Date.now(),
    });
  } catch (e) {
    logger.error(`[DB] saveReferral: ${e.message}`);
    return null;
  }
}

async function getAffiliateStats(telegramId) {
  const sb = _sb();
  if (!sb) return null;
  try {
    const { data, error } = await sb.from('affiliate_stats').select('*').eq('telegram_id', String(telegramId)).maybeSingle();
    if (error) throw error;
    return data
      ? rowToDoc(SPECS.affiliate_stats, data)
      : { pendingPayout: 0, totalEarned: 0, level1Count: 0, level2Count: 0 };
  } catch (e) {
    logger.error(`[DB] getAffiliateStats: ${e.message}`);
    return null;
  }
}

async function updateAffiliateStats(telegramId, patch) {
  const sb = _sb();
  if (!sb) return null;
  try {
    const spec = SPECS.affiliate_stats;
    const tid  = String(telegramId);
    const { data: existing, error: e1 } = await sb.from('affiliate_stats').select('*').eq('telegram_id', tid).maybeSingle();
    if (e1) throw e1;
    const merged = existing ? rowToDoc(spec, existing) : {};
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined) continue;
      merged[k] = isInc(v) ? (Number(merged[k]) || 0) + v.__inc : v;
    }
    const row = docToRow(spec, tid, merged);
    row.updated_at = new Date().toISOString();
    const { error } = await sb.from('affiliate_stats').upsert(row, { onConflict: 'telegram_id' });
    if (error) throw error;
    return true;
  } catch (e) {
    logger.error(`[DB] updateAffiliateStats: ${e.message}`);
    return null;
  }
}

// ─── TOURNOIS ─────────────────────────────────────────────────────────────────

async function getTournamentRankings(week) {
  try {
    return await _selectRows(SPECS.tournament_rankings, q => q.eq('week', String(week)).order('rank', { ascending: true }));
  } catch (e) {
    logger.error(`[DB] getTournamentRankings: ${e.message}`);
    return [];
  }
}

async function saveTournamentEntry(entryData) {
  try {
    return await _insertRow(SPECS.tournament_rankings, _uniqueId(), { ...entryData, createdAt: Date.now() });
  } catch (e) {
    logger.error(`[DB] saveTournamentEntry: ${e.message}`);
    return null;
  }
}

// ─── PARAMÈTRES GLOBAUX ───────────────────────────────────────────────────────

const DEFAULT_SETTINGS = { demoOnlyMode: false, promoMode: false, promoEndDate: null };
let _settingsCache   = null;
let _settingsCacheTs = 0;
const SETTINGS_CACHE_TTL = 60 * 1000;

async function getGlobalSettings() {
  const now = Date.now();
  if (_settingsCache && (now - _settingsCacheTs) < SETTINGS_CACHE_TTL) return _settingsCache;
  const sb = _sb();
  if (!sb) return DEFAULT_SETTINGS;
  try {
    const { data, error } = await sb.from('settings').select('data').eq('key', 'global').maybeSingle();
    if (error) throw error;
    const out = data ? { ...DEFAULT_SETTINGS, ...data.data } : DEFAULT_SETTINGS;
    _settingsCache   = out;
    _settingsCacheTs = now;
    return out;
  } catch (e) {
    logger.error(`[DB] getGlobalSettings: ${e.message}`);
    return DEFAULT_SETTINGS;
  }
}

async function updateGlobalSettings(patch) {
  const sb = _sb();
  if (!sb) return null;
  try {
    const { data: cur, error: e1 } = await sb.from('settings').select('data').eq('key', 'global').maybeSingle();
    if (e1) throw e1;
    const merged = { ...(cur ? cur.data : {}), ...patch, updatedAt: Date.now() };
    const { error } = await sb.from('settings').upsert(
      { key: 'global', data: merged, updated_at: new Date().toISOString() }, { onConflict: 'key' });
    if (error) throw error;
    _settingsCache   = null;
    _settingsCacheTs = 0;
    return await getGlobalSettings();
  } catch (e) {
    logger.error(`[DB] updateGlobalSettings: ${e.message}`);
    return null;
  }
}

// ─── LOGS D'ERREURS / SCANNER ─────────────────────────────────────────────────

async function logError(entry) {
  try {
    return await _insertRow(SPECS.error_logs, _uniqueId(), { ...entry, createdAt: Date.now() });
  } catch (e) {
    logger.error(`[DB] logError: ${e.message}`);
    return null;
  }
}

async function saveScannerHistory(record) {
  const sb = _sb();
  if (!sb) return null;
  try {
    const { error } = await sb.from('scanner_history').insert({
      id: _uniqueId(), opportunities: record.opportunities || [], stats: record.stats || {},
    });
    if (error) throw error;
    return true;
  } catch (e) {
    logger.error(`[DB] saveScannerHistory: ${e.message}`);
    return null;
  }
}

// ─── STOCKAGE GÉNÉRIQUE TRANSITOIRE (collections sans table dédiée) ───────────

function _docOut(row) {
  if (!row) return null;
  return { createdAt: toMs(row.created_at), ...row.data, id: row.id };
}

async function docGet(collection, id) {
  const sb = _sb();
  if (!sb) return null;
  try {
    const { data, error } = await sb.from('documents').select('*').eq('collection', collection).eq('id', String(id)).maybeSingle();
    if (error) throw error;
    return _docOut(data);
  } catch (e) {
    logger.error(`[DB] docGet(${collection}): ${e.message}`);
    return null;
  }
}

/** merge=true : fusion (comme set(...,{merge:true})) ; merge=false : remplace. Supporte increment(). */
async function docSet(collection, id, patch = {}, { merge = true } = {}) {
  const sb = _sb();
  if (!sb) return null;
  try {
    const data = {}, inc = {};
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined) continue;
      if (isInc(v)) inc[k] = v.__inc; else data[k] = v;
    }
    const { error } = await sb.rpc('doc_apply', {
      p_collection: collection, p_id: String(id), p_data: data, p_inc: inc, p_replace: !merge,
    });
    if (error) throw error;
    return true;
  } catch (e) {
    logger.error(`[DB] docSet(${collection}): ${e.message}`);
    return null;
  }
}

async function docAdd(collection, data) {
  const id = _uniqueId();
  const ok = await docSet(collection, id, data, { merge: false });
  return ok ? { id, ...data } : null;
}

async function docDelete(collection, id) {
  const sb = _sb();
  if (!sb) return null;
  try {
    const { error } = await sb.from('documents').delete().eq('collection', collection).eq('id', String(id));
    if (error) throw error;
    return true;
  } catch (e) {
    logger.error(`[DB] docDelete(${collection}): ${e.message}`);
    return null;
  }
}

/** Filtres égalité sur champs du document (comparaison texte). Tri : created_at uniquement. */
async function docQuery(collection, { eq = {}, neq = {}, order = null, limit = null } = {}) {
  const sb = _sb();
  if (!sb) return [];
  try {
    let q = sb.from('documents').select('*').eq('collection', collection);
    for (const [k, v] of Object.entries(eq))  q = q.eq(`data->>${k}`, String(v));
    for (const [k, v] of Object.entries(neq)) q = q.neq(`data->>${k}`, String(v));
    if (order) q = q.order('created_at', { ascending: order === 'asc' });
    if (limit) q = q.limit(limit);
    const { data, error } = await q;
    if (error) throw error;
    return (data || []).map(_docOut);
  } catch (e) {
    logger.error(`[DB] docQuery(${collection}): ${e.message}`);
    return [];
  }
}

// Ex-Realtime Database : chemins stockés dans documents (collection "rtdb")
const rtdbGet = async (path) => { const d = await docGet('rtdb', path); return d ? d.value : null; };
const rtdbSet = async (path, value) => docSet('rtdb', path, { value }, { merge: false });

// ─── LECTURES POUR L'API ADMIN (remplace les lectures Firestore du navigateur) ─

async function listRecords(name, { limit = 500, orderCol = null, ascending = null } = {}) {
  const spec = SPECS[name];
  if (!spec) throw new Error(`Collection inconnue : ${name}`);
  try {
    const col = orderCol || spec.order.col;
    const asc = ascending === null ? spec.order.asc : ascending;
    return await _selectRows(spec, q => q.order(col, { ascending: asc }).limit(limit));
  } catch (e) {
    logger.error(`[DB] listRecords(${name}): ${e.message}`);
    return [];
  }
}

async function getAdminStats() {
  const sb = _sb();
  if (!sb) return null;
  const { data, error } = await sb.rpc('admin_stats');
  if (error) throw error;
  return { ...data, planCounts: { gratuit: 0, standard: 0, vip: 0, haute_gamme: 0, ...(data.planCounts || {}) } };
}

// ─── EXPORTS ──────────────────────────────────────────────────────────────────

module.exports = {
  db, getClient, connectDatabase, disconnectDatabase, isDatabaseConnected, countUsers,
  rtdb: null, // ex-Realtime Database supprimée : utiliser rtdbGet/rtdbSet
  increment,

  getUser, updateUser, createUser, deleteUser, incrementUser,
  saveBinanceKeys, updateUserTradingConfig, getUserStats,
  getActiveTradingUsers, getEngineCounts, listUsers,

  saveTrade, closeTrade, getTrade,
  getOpenTrades, getOpenTradesForUser, getAllClosedTrades,
  getTradeHistory, updateTradeCommission,

  saveCommission, getUnpaidCommissions, getCommissionsByPeriod,
  saveSubscription, getPendingSubscriptions, approveSubscription,
  saveWithdrawal, updateWithdrawal, getPendingWithdrawals,
  saveReferral, getAffiliateStats, updateAffiliateStats,
  getTournamentRankings, saveTournamentEntry,
  getGlobalSettings, updateGlobalSettings,

  logError, saveScannerHistory,
  docGet, docSet, docAdd, docDelete, docQuery, rtdbGet, rtdbSet,
  listRecords, getAdminStats,

  _internals: { SPECS, docToRow, rowToDoc, splitUserPatch, toIso, toMs },
};