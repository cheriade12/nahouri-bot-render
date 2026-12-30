'use strict';
// Rejoue la même logique que le robot sur 6 mois de bougies 1 h.
const core = require('./core');
const { history, indicators } = require('./market');
const HOURS = 4380, WARMUP = 300;

async function backtest(symbol, profile) {
  const rows = await history(symbol, HOURS + WARMUP);
  if (rows.length < WARMUP + 500) throw new Error('historique insuffisant');
  const closes = rows.map((r) => Number(r[4]));
  const p = core.PROFILES[profile];
  const runs = Object.keys(core.STRATEGIES).map((key) => ({
    key, state: core.init(closes[WARMUP], rows[WARMUP][0], key), peak: 100, drop: 0, sales: 0, wins: 0, running: true,
  }));
  for (let i = WARMUP; i < rows.length; i++) {
    const m = { price: closes[i], ...indicators(closes.slice(i - 299, i)) };
    for (const run of runs) {
      if (!run.running) continue;
      const out = core.step(run.state, symbol, p, m, rows[i][0] + 3600000);
      run.running = out.running;
      for (const t of out.trades) if (t.side === 'sell') { run.sales++; if (t.pnl > 0) run.wins++; }
      const eq = core.equity(run.state, m.price);
      run.peak = Math.max(run.peak, eq);
      run.drop = Math.max(run.drop, (run.peak - eq) / run.peak);
    }
    if (i % 500 === 0) await new Promise((r) => setImmediate(r));
  }
  const last = closes[closes.length - 1];
  return {
    hold: (last / closes[WARMUP] * (1 - core.FEE - core.SLIP) ** 2 - 1) * 100,
    results: runs.map((r) => ({
      key: r.key, perf: core.equity(r.state, last) - 100, drop: r.drop * 100,
      sales: r.sales, wins: r.wins, halted: !r.running,
    })),
  };
}

module.exports = { backtest };