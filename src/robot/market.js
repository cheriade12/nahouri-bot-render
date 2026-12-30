'use strict';
const BASES = ['https://data-api.binance.vision', 'https://api.binance.com'];
const SYMBOLS = ['BTC', 'ETH', 'BNB', 'SOL', 'XRP', 'ADA'];
const cache = new Map();

async function klines(symbol, query) {
  let error;
  for (const base of BASES) {
    try {
      const res = await fetch(`${base}/api/v3/klines?symbol=${symbol}USDT&interval=1h&${query}`, { signal: AbortSignal.timeout(10000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (e) { error = e; }
  }
  throw error;
}

function ema(v, p) {
  const k = 2 / (p + 1);
  let e = v.slice(0, p).reduce((a, b) => a + b, 0) / p;
  for (let i = p; i < v.length; i++) e = v[i] * k + e * (1 - k);
  return e;
}

function rsi(v, p = 14) {
  let g = 0, l = 0;
  for (let i = 1; i < v.length; i++) {
    const d = v[i] - v[i - 1], up = Math.max(d, 0), down = Math.max(-d, 0);
    if (i <= p) { g += up / p; l += down / p; }
    else { g = (g * (p - 1) + up) / p; l = (l * (p - 1) + down) / p; }
  }
  return l === 0 ? 100 : 100 - 100 / (1 + g / l);
}

function indicators(closed) {
  const last = closed.slice(-20);
  const sma20 = last.reduce((a, b) => a + b, 0) / 20;
  const dev = Math.sqrt(last.reduce((a, b) => a + (b - sma20) ** 2, 0) / 20);
  return { rsi: rsi(closed), ema20: ema(closed, 20), ema50: ema(closed, 50), ema200: ema(closed, 200), sma20, lower: sma20 - 2 * dev };
}

async function market(symbol) {
  const rows = await klines(symbol, 'limit=300');
  if (rows.length < 250) throw new Error('données insuffisantes');
  if (Date.now() - rows[rows.length - 1][0] > 2 * 3600000) throw new Error('prix périmé');
  const closes = rows.map((r) => Number(r[4]));
  return { price: closes[closes.length - 1], ...indicators(closes.slice(0, -1)) };
}

async function history(symbol, hours) {
  const hit = cache.get(symbol);
  if (hit && Date.now() - hit.at < 3600000) return hit.rows;
  let rows = [], end = Date.now();
  while (rows.length < hours) {
    const batch = await klines(symbol, `limit=1000&endTime=${end}`);
    if (!batch.length) break;
    rows = batch.concat(rows);
    end = batch[0][0] - 1;
  }
  rows = rows.slice(-hours - 1, -1);
  cache.set(symbol, { rows, at: Date.now() });
  return rows;
}

module.exports = { market, history, indicators, SYMBOLS };