'use strict';
const { createClient } = require('@supabase/supabase-js');
const crypto = require('../utils/crypto-utils');
let client;
const sb = () => client || (client = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } }));
const unwrap = ({ data, error }) => { if (error) throw new Error(error.message); return data; };

async function get(id, mode) {
  const row = unwrap(await sb().from('exchange_keys').select('*').eq('telegram_id', String(id)).eq('mode', mode).maybeSingle());
  if (!row) return null;
  const key = crypto.decryptKey(row.api_key_enc), secret = crypto.decryptKey(row.secret_key_enc);
  return key && secret ? { key, secret } : null;
}
async function save(id, mode, key, secret) {
  const a = crypto.encryptKey(key), b = crypto.encryptKey(secret);
  if (!a || !b) throw new Error('chiffrement impossible');
  unwrap(await sb().from('exchange_keys').upsert({ telegram_id: String(id), mode, api_key_enc: a, secret_key_enc: b }));
}
async function remove(id, mode) {
  let q = sb().from('exchange_keys').delete().eq('telegram_id', String(id));
  if (mode) q = q.eq('mode', mode);
  unwrap(await q);
}
module.exports = { get, save, remove };