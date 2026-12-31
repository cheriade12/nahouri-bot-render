'use strict';
// Envoie au Testnet l'ordre décidé par le robot, puis corrige l'état avec l'exécution réelle.
const store = require('./store');
const keys = require('./keys');
const { testnetOrder } = require('./exchange');

async function fill(r, state, trades, clientId) {
  let creds;
  try { creds = await keys.get(r.telegram_id, 'testnet'); } catch (e) { e.rejected = true; throw e; }
  if (!creds) throw Object.assign(new Error('clés Testnet absentes'), { rejected: true });
  const pair = `${r.symbol}USDT`;
  if (trades[0].side === 'buy') {
    const t = trades[0], planned = t.qty * t.price + t.fee;
    const o = await testnetOrder(creds, pair, 'BUY', planned, clientId);
    const got = o.qty - o.baseFee, diff = o.quote - planned;
    state.qty += got - t.qty; state.cost += diff; state.cash -= diff;
    const lot = state.lots[state.lots.length - 1];
    lot.qty = got; lot.cost = o.quote; lot.price = o.quote / o.qty;
    t.qty = got; t.price = lot.price; t.fee = o.baseFee * lot.price;
    return;
  }
  const total = trades.reduce((a, t) => a + t.qty, 0);
  const planned = trades.reduce((a, t) => a + t.qty * t.price - t.fee, 0);
  const o = await testnetOrder(creds, pair, 'SELL', total, clientId);
  const diff = o.quote - o.quoteFee - planned;
  state.cash += diff;
  for (const t of trades) {
    const share = t.qty / total;
    t.pnl += diff * share; t.price = o.quote / o.qty; t.fee = o.quoteFee * share;
  }
}

// Marque l'ordre AVANT l'envoi : en cas de doute, le robot reste bloqué au lieu de renvoyer.
async function commit(r, state, running, trades) {
  if (state.mode !== 'testnet' || !trades.length) return store.apply(r, running, state, trades);
  const clientId = `nh${r.telegram_id}-${r.version}-${trades[0].side[0]}`;
  if (!(await store.apply(r, r.running, { ...r.state, pending: clientId }, []))) return false;
  const next = { ...r, version: r.version + 1 };
  try {
    await fill(r, state, trades, clientId);
  } catch (e) {
    await store.apply(next, false, e.rejected ? r.state : { ...r.state, pending: clientId }, []);
    throw Object.assign(new Error(e.rejected ? `Ordre refusé : ${e.message}` : 'Ordre incertain : robot bloqué.'), { notify: true });
  }
  if (!(await store.apply(next, running, state, trades))) {
    throw Object.assign(new Error('Ordre exécuté mais non enregistré : robot bloqué.'), { notify: true });
  }
  return true;
}

module.exports = { commit };