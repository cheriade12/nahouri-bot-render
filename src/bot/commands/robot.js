'use strict';
const { show, kb, MENU_BTN } = require('../ui');
const store = require('../../robot/store');
const core = require('../../robot/core');
const engine = require('../../robot/engine');
const billing = require('../../robot/billing');
const keys = require('../../robot/keys');
const { backtest } = require('../../robot/backtest');
const { market, SYMBOLS } = require('../../robot/market');

const btn = (text, callback_data) => ({ text, callback_data });
const sign = (n) => (n >= 0 ? '+' : '') + n.toFixed(2);
const upsell = (ctx) => show(ctx, '🔒 Cette option demande un plan supérieur.', kb([[btn('💎 Voir les plans', 'plans')], [btn('◀️ Robot', 'rb_menu')]]));

async function menu(ctx, note = '') {
  const r = await store.get(String(ctx.from.id));
  if (!r) {
    return show(ctx, '🤖 *Mon robot*\n\nSimulation ou Testnet Binance : argent fictif uniquement.',
      kb([[btn('➕ Créer mon robot', 'rb_new')], MENU_BTN]));
  }
  const s = r.state, p = core.PROFILES[r.profile], strategy = s.strategy || 'dca';
  let perf = 'Prix indisponible pour le moment.';
  try {
    const m = await market(r.symbol), eq = core.equity(s, m.price);
    perf = `Valeur : *${eq.toFixed(2)} USDT* (≈ ${Math.round(eq * 600)} FCFA, taux fixe)\n` +
      `Résultat : *${sign((eq / s.capital - 1) * 100)} %*\n` +
      `Position : ${s.qty ? `${s.cost.toFixed(2)} USDT investis` : 'aucune'}\n` +
      `Filtre marché : ${core.suitable(strategy, m, m.price) ? '🟢 achats autorisés' : '🔴 achats suspendus'}`;
  } catch (_) { /* affichage sans prix */ }
  const rows = [];
  if (r.running) rows.push([btn('⛔ Arrêt d’urgence', 'rb_stop')]);
  else {
    if (s.stopReason !== 'drawdown' && !s.pending) rows.push([btn('▶️ Reprendre', 'rb_start')]);
    rows.push([btn('➕ Nouveau robot', 'rb_new')]);
  }
  rows.push([btn('🧪 Tester sur 6 mois', `rb_p_${r.symbol}_${r.profile}`)]);
  rows.push([btn('📜 Journal', 'rb_trades'), btn('🔄 Actualiser', 'rb_menu')], MENU_BTN);
  return show(ctx, `🤖 *Mon robot — ${s.mode === 'testnet' ? 'TESTNET' : 'SIMULATION'}*\n${note}\n` +
    `${r.symbol}/USDT · ${core.STRATEGIES[strategy]} · ${p.label}\nÉtat : ${r.running ? '🟢 actif' : '⚪ arrêté'}\n\n${perf}`, kb(rows));
}

async function compare(ctx, symbol, profile) {
  const plan = await billing.access(ctx.from.id);
  if (!plan.symbols.includes(symbol)) return upsell(ctx);
  const launch = plan.strategies.map((k) => [
    btn(`▶️ ${core.STRATEGIES[k]}`, `rb_go_${symbol}_${profile}_${k}`),
    btn('Testnet', `rb_gt_${symbol}_${profile}_${k}`),
  ]);
  const back = [btn('◀️ Robot', 'rb_menu')];
  if (!plan.backtest) {
    return show(ctx, `*${symbol}/USDT* · ${core.PROFILES[profile].label}\n\nGauche : simulation. Droite : Testnet.`, kb([...launch, back]));
  }
  await show(ctx, '⏳ Test des 4 stratégies sur 6 mois…');
  const { hold, results } = await backtest(symbol, profile);
  const lines = results.map((x) => `*${core.STRATEGIES[x.key]}* : ${sign(x.perf)} %\n` +
    `   pire baisse ${x.drop.toFixed(1)} % · ${x.sales} ventes, ${x.wins} gagnantes${x.halted ? ' · arrêté par la protection' : ''}`);
  return show(ctx, `🧪 *TEST ${symbol}/USDT — 6 mois*\n${core.PROFILES[profile].label}, frais inclus\n\n` +
    `${lines.join('\n')}\n\nAcheter et garder : ${sign(hold)} %\n\n` +
    '_Gauche : simulation. Droite : Testnet. Le passé ne garantit pas l’avenir._', kb([...launch, back]));
}

async function launch(ctx, id, symbol, profile, strategy, testnet) {
  const plan = await billing.access(id);
  if (!plan.symbols.includes(symbol) || !plan.strategies.includes(strategy)) return upsell(ctx);
  if (testnet && !(await keys.get(id, 'testnet'))) return menu(ctx, 'Connecte d’abord tes clés Testnet dans 📈 Robot.');
  const old = await store.get(id);
  if (old && old.running) return menu(ctx, 'Arrête d’abord le robot actuel.');
  const m = await market(symbol);
  const state = core.init(m.price, Date.now(), strategy, testnet ? 1000 : 100);
  state.mode = testnet ? 'testnet' : 'sim';
  await store.create({ telegram_id: id, symbol, profile, running: true, state, version: old ? old.version + 1 : 0 });
  return menu(ctx, '✅ Robot lancé.');
}

async function handle(ctx) {
  await ctx.answerCbQuery().catch(() => {});
  const id = String(ctx.from.id);
  const [, action, symbol, profile, strategy] = ctx.callbackQuery.data.split('_');
  const valid = SYMBOLS.includes(symbol);

  if (action === 'new') {
    return show(ctx, 'Choisis la crypto :', kb([SYMBOLS.slice(0, 3).map((x) => btn(x, `rb_s_${x}`)),
      SYMBOLS.slice(3).map((x) => btn(x, `rb_s_${x}`)), MENU_BTN]));
  }
  if (action === 's' && valid) {
    const rows = Object.entries(core.PROFILES).map(([k, p]) => [btn(
      `${p.label} : stop ${Math.round(p.sl * 100)} %, perte max ${Math.round(p.dd * 100)} %`, `rb_p_${symbol}_${k}`)]);
    return show(ctx, 'Choisis la protection :', kb([...rows, MENU_BTN]));
  }
  if (action === 'p' && valid && core.PROFILES[profile]) return compare(ctx, symbol, profile);
  if ((action === 'go' || action === 'gt') && valid && core.PROFILES[profile] && core.STRATEGIES[strategy]) {
    return launch(ctx, id, symbol, profile, strategy, action === 'gt');
  }
  if (action === 'stop') {
    const result = await engine.emergencyStop(id);
    return menu(ctx, result === 'kept' ? '⚠️ Robot arrêté, position conservée : vérifie ton compte.' : '⛔ Robot arrêté.');
  }
  if (action === 'start') {
    const r = await store.get(id);
    if (!r || r.state.stopReason === 'drawdown' || r.state.pending) return menu(ctx);
    const plan = await billing.access(id);
    if (!plan.symbols.includes(r.symbol) || !plan.strategies.includes(r.state.strategy || 'dca')) return upsell(ctx);
    await store.apply(r, true, r.state, []);
    return menu(ctx);
  }
  if (action === 'trades') {
    const r = await store.get(id);
    const list = r ? await store.trades(id, r.state.startedAt) : [];
    const text = list.map((t) => `${t.side === 'buy' ? '🟢' : '🔴'} ${t.symbol} à ${Number(t.price).toFixed(4)} · ${t.reason}` +
      (t.pnl === null ? '' : ` · ${sign(Number(t.pnl))} USDT`)).join('\n') || 'Aucun ordre pour le moment.';
    return show(ctx, `📜 *Journal*\n\n${text}`, kb([[btn('◀️ Robot', 'rb_menu')]]));
  }
  return menu(ctx);
}

module.exports = { menu, handle };