'use strict';
const logger = require('../utils/logger');
const store = require('./store');
const core = require('./core');
const { market } = require('./market');
const { commit } = require('./execute');

let timer = null, busy = false;
const label = (s) => (s.mode === 'testnet' ? 'TESTNET' : 'SIMULATION');
const describe = (s, t) => `🤖 ${label(s)} — ${t.side === 'buy' ? '🟢 Achat' : '🔴 Vente'} ${t.symbol}\n` +
  `Prix : ${t.price.toFixed(4)} USDT\nMotif : ${t.reason}` +
  (t.pnl === null ? '' : `\nRésultat net : ${t.pnl >= 0 ? '+' : ''}${t.pnl.toFixed(2)} USDT`);
const copy = (s) => JSON.parse(JSON.stringify(s));

async function tick(bot) {
  if (busy) return;
  busy = true;
  const say = (id, text) => bot.telegram.sendMessage(id, text).catch(() => {});
  try {
    const cache = new Map();
    for (const r of await store.running()) {
      try {
        if (r.state.pending) {
          if (await store.apply(r, false, r.state, [])) await say(r.telegram_id, '🛑 Ordre incertain : robot arrêté. Vérifie le Testnet.');
          continue;
        }
        if (!cache.has(r.symbol)) cache.set(r.symbol, await market(r.symbol));
        const state = copy(r.state);
        const out = core.step(state, r.symbol, core.PROFILES[r.profile], cache.get(r.symbol), Date.now());
        if (!(await commit(r, state, out.running, out.trades))) continue;
        for (const t of out.trades) await say(r.telegram_id, describe(state, t));
        if (!out.running) await say(r.telegram_id, '🛑 Robot arrêté : perte maximale atteinte.');
      } catch (e) {
        logger.warn(`[Robot] ${r.symbol} : ${e.message}`);
        if (e.notify) await say(r.telegram_id, `🛑 ${e.message}`);
      }
    }
  } catch (e) { logger.error(`[Robot] ${e.message}`); }
  finally { busy = false; }
}

async function emergencyStop(id) {
  for (let i = 0; i < 3; i++) {
    const r = await store.get(id);
    if (!r) return 'none';
    if (r.state.pending) { if (await store.apply(r, false, r.state, [])) return 'kept'; continue; }
    const state = copy(r.state);
    let trades = [], result = 'sold';
    try {
      const m = await market(r.symbol);
      trades = core.sellAll(state, r.symbol, m.price, 'Arrêt d’urgence');
    } catch (_) { if (state.qty) result = 'kept'; }
    try {
      if (await commit(r, state, false, trades)) return result;
    } catch (e) { logger.warn(`[Robot] arrêt : ${e.message}`); return 'kept'; }
  }
  throw new Error('arrêt non enregistré');
}

function start(bot) {
  if (timer) return;
  timer = setInterval(() => tick(bot), 60000);
  tick(bot);
  logger.info('[Robot] moteur démarré (simulation et testnet)');
}
function stop() { clearInterval(timer); timer = null; }

module.exports = { start, stop, emergencyStop };