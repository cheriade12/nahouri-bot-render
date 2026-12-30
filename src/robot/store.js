'use strict';
const { createClient } = require('@supabase/supabase-js');
let client;
const sb = () => client || (client = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } }));
const unwrap = ({ data, error }) => { if (error) throw new Error(error.message); return data; };

const get = async (id) => unwrap(await sb().from('robots').select('*').eq('telegram_id', id).maybeSingle());
const running = async () => unwrap(await sb().from('robots').select('*').eq('running', true));
const create = async (row) => unwrap(await sb().from('robots').upsert(row));
const apply = async (r, isRunning, state, trades) => unwrap(await sb().rpc('rb_apply',
  { p_tid: r.telegram_id, p_version: r.version, p_running: isRunning, p_state: state, p_trades: trades }));
const trades = async (id, since, limit = 8) => unwrap(await sb().from('robot_trades').select('*')
  .eq('telegram_id', id).gte('created_at', new Date(since).toISOString()).order('id', { ascending: false }).limit(limit));

module.exports = { get, running, create, apply, trades };