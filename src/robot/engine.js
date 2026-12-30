'use strict';
const logger = require('../utils/logger');
const store = require('./store');
const core = require('./core');
const { market } = require('./market');

let timer = null, busy = false;

const describe = (t) => `🤖 *SIMULATION* — ${t.side === 'buy' ? '🟢 Achat' : '🔴 Vente'} ${t.symbol}\n` +
  `Prix : ${t.price.toFixed(4)} USDT\nMotif : ${t.reason}` +
  (t.pnl === null ? '' : `\nRésultat net : ${t.pnl >= 0 ? '+' : ''}${t.pnl.toFixed(2)} USDT`);

async function tick(bot) {
  if (busy) return;
  busy = true;
  try {
    const cache = new Map();
    for (const r of await store.running()) {
      try {
        if (!cache.has(r.symbol)) cache.set(r.symbol, await market(r.symbol));
        const state = { ...r.state };
        const out = core.step(state, r.symbol, core.PROFILES[r.profile], cache.get(r.symbol), Date.now());
        if (!(await store.apply(r, out.running, state, out.trades))) continue;
        for (const t of out.trades) await bot.telegram.sendMessage(r.telegram_id, describe(t), { parse_mode: 'Markdown' }).catch(() => {});
        if (!out.running) await bot.telegram.sendMessage(r.telegram_id, '🛑 Robot arrêté : perte maximale atteinte.').catch(() => {});
      } catch (e) { logger.warn(`[Robot] ${r.symbol} : ${e.message}`); }
    }
  } catch (e) { logger.error(`[Robot] ${e.message}`); }
  finally { busy = false; }
}

async function emergencyStop(id) {
  for (let i = 0; i < 3; i++) {
    const r = await store.get(id);
    if (!r) return 'none';
    const state = { ...r.state };
    let trades = [], result = 'sold';
    try {
      const m = await market(r.symbol);
      trades = core.sellAll(state, r.symbol, m.price, 'Arrêt d’urgence');
    } catch (_) { if (state.qty) result = 'kept'; }
    if (await store.apply(r, false, state, trades)) return result;
  }
  throw new Error('arrêt non enregistré');
}

function start(bot) {
  if (timer) return;
  timer = setInterval(() => tick(bot), 60000);
  tick(bot);
  logger.info('[Robot] moteur de simulation démarré');
}
function stop() { clearInterval(timer); timer = null; }

module.exports = { start, stop, emergencyStop };