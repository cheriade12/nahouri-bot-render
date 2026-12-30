'use strict';
const { createClient } = require('@supabase/supabase-js');
const logger = require('../utils/logger');
const { planOrDefault } = require('../config/plans');
const { isAdminId } = require('../bot/guards');

let client, timer;
const sb = () => client || (client = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } }));
const unwrap = ({ data, error }) => { if (error) throw new Error(error.message); return data; };

async function access(id) {
  if (isAdminId(id)) return planOrDefault('vip');
  const u = unwrap(await sb().from('users').select('plan,data').eq('telegram_id', String(id)).maybeSingle());
  const until = Number(u?.data?.planExpiresAt || 0);
  return planOrDefault(until && until < Date.now() ? 'gratuit' : u?.plan);
}
const activate = async (id, charge, plan, stars) => unwrap(await sb().rpc('stars_activate',
  { p_tid: String(id), p_charge: charge, p_plan: plan, p_amount: stars, p_days: 30 }));
const revoke = async (id, charge) => unwrap(await sb().rpc('stars_refund', { p_tid: String(id), p_charge: charge }));
const expire = async () => {
  try { unwrap(await sb().rpc('stars_expire')); } catch (e) { logger.warn(`[Billing] ${e.message}`); }
};
function start() { if (!timer) { expire(); timer = setInterval(expire, 3600000); } }

module.exports = { access, activate, revoke, expire, start };