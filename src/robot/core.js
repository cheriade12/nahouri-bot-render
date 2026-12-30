'use strict';
// Logique pure : 4 stratégies + protections. Frais et glissement inclus.
const FEE = 0.001, SLIP = 0.0005, MIN_ORDER = 5, HOUR = 3600000;

const PROFILES = {
  prudent:   { label: '🛡 Prudent',   chunk: 0.05, max: 0.30, every: 12, sl: 0.04, arm: 0.025, trail: 0.01,  tp: 0.06, grid: 0.02,  day: 0.02, dd: 0.06 },
  equilibre: { label: '⚖️ Équilibré', chunk: 0.10, max: 0.50, every: 6,  sl: 0.05, arm: 0.03,  trail: 0.015, tp: 0.08, grid: 0.015, day: 0.03, dd: 0.10 },
  dynamique: { label: '🔥 Dynamique', chunk: 0.15, max: 0.75, every: 4,  sl: 0.07, arm: 0.04,  trail: 0.02,  tp: 0.12, grid: 0.012, day: 0.05, dd: 0.15 },
};
const STRATEGIES = { dca: 'DCA', grid: 'Grid', trend: 'Suivi de tendance', reversion: 'Retour à la moyenne' };

const init = (price, now, strategy = 'dca', capital = 100) => ({
  strategy, capital, cash: capital, qty: 0, cost: 0, lots: [], peak: 0, lastBuyAt: 0, cooldownUntil: 0,
  day: '', dayStart: capital, peakEq: capital, startPrice: price, startedAt: now, stopReason: null,
});

const equity = (s, price) => s.cash + s.qty * price * (1 - SLIP) * (1 - FEE);

// Le marché convient-il à la stratégie ?
function suitable(strategy, m, price) {
  if (strategy === 'grid') return price >= m.ema200 * 0.97;
  if (strategy === 'reversion') return price >= m.ema200 * 0.95;
  return m.ema50 >= m.ema200;
}

function sell(s, symbol, price, qty, cost, reason) {
  const fill = price * (1 - SLIP), gross = qty * fill, fee = gross * FEE;
  s.cash += gross - fee; s.qty -= qty; s.cost -= cost;
  return { symbol, side: 'sell', price: fill, qty, fee, pnl: gross - fee - cost, reason };
}

function sellAll(s, symbol, price, reason) {
  if (!s.qty) return [];
  const trade = sell(s, symbol, price, s.qty, s.cost, reason);
  s.qty = 0; s.cost = 0; s.peak = 0; s.lots = [];
  return [trade];
}

function exits(s, symbol, p, m, now) {
  const { price } = m;
  const gain = price / (s.cost / s.qty) - 1;
  if (gain <= -p.sl) { s.cooldownUntil = now + 24 * HOUR; return sellAll(s, symbol, price, 'Stop-loss'); }

  if (s.strategy === 'grid') {
    const trades = [];
    s.lots = (s.lots || []).filter((lot) => {
      if (price < lot.price * (1 + p.grid)) return true;
      trades.push(sell(s, symbol, price, lot.qty, lot.cost, 'Palier de grille'));
      return false;
    });
    if (!s.lots.length) { s.qty = 0; s.cost = 0; }
    return trades;
  }
  if (s.strategy === 'reversion') return price >= m.sma20 ? sellAll(s, symbol, price, 'Retour à la moyenne') : [];

  const best = s.peak / (s.cost / s.qty) - 1;
  if (s.strategy === 'trend') {
    if (m.ema20 < m.ema50) return sellAll(s, symbol, price, 'Fin de tendance');
    if (best >= p.arm && price <= s.peak * (1 - 2 * p.trail)) return sellAll(s, symbol, price, 'Stop suiveur');
    return [];
  }
  if (gain >= p.tp) return sellAll(s, symbol, price, 'Objectif atteint');
  if (best >= p.arm && price <= s.peak * (1 - p.trail)) return sellAll(s, symbol, price, 'Stop suiveur');
  return [];
}

function amountToBuy(s, p, m, now) {
  const { price } = m;
  if (now < s.cooldownUntil || !suitable(s.strategy, m, price)) return 0;
  const room = Math.min(s.cash, s.capital * p.max - s.cost);
  const chunk = Math.min(s.capital * p.chunk, room);
  if (s.strategy === 'trend') return !s.qty && m.ema20 > m.ema50 && price > m.ema200 && m.rsi < 70 ? room : 0;
  if (s.strategy === 'reversion') return !s.qty && price < m.lower && m.rsi < 35 ? room : 0;
  if (s.strategy === 'grid') {
    const lots = s.lots || [];
    const low = Math.min(...lots.map((l) => l.price));
    return m.rsi < 65 && (!lots.length || price <= low * (1 - p.grid)) ? chunk : 0;
  }
  return now - s.lastBuyAt >= p.every * HOUR && m.rsi < 65 ? chunk : 0;
}

function step(s, symbol, p, m, now) {
  const { price } = m;
  s.strategy = s.strategy || 'dca';
  const day = new Date(now).toISOString().slice(0, 10);
  if (s.day !== day) { s.day = day; s.dayStart = equity(s, price); }
  const eq = equity(s, price);
  s.peakEq = Math.max(s.peakEq, eq);

  if ((s.peakEq - eq) / s.peakEq >= p.dd) {
    s.stopReason = 'drawdown';
    return { running: false, trades: sellAll(s, symbol, price, 'Drawdown maximal') };
  }
  if ((s.dayStart - eq) / s.dayStart >= p.day) {
    s.cooldownUntil = Date.parse(day) + 24 * HOUR;
    return { running: true, trades: sellAll(s, symbol, price, 'Limite de perte du jour') };
  }
  if (s.qty) {
    s.peak = Math.max(s.peak, price);
    const trades = exits(s, symbol, p, m, now);
    if (trades.length) return { running: true, trades };
  }

  const usdt = amountToBuy(s, p, m, now);
  if (usdt < MIN_ORDER) return { running: true, trades: [] };
  const fill = price * (1 + SLIP), fee = usdt * FEE, qty = (usdt - fee) / fill;
  s.cash -= usdt; s.cost += usdt; s.qty += qty; s.lastBuyAt = now; s.peak = Math.max(s.peak, price);
  s.lots = [...(s.lots || []), { qty, cost: usdt, price: fill }];
  return { running: true, trades: [{ symbol, side: 'buy', price: fill, qty, fee, pnl: null, reason: STRATEGIES[s.strategy] }] };
}

module.exports = { PROFILES, STRATEGIES, FEE, SLIP, init, equity, suitable, sellAll, step };