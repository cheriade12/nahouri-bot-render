'use strict';
const crypto = require('crypto');
const express = require('express');
const logger = require('../utils/logger');
const db = require('../storage/database');
const store = require('./store');
const core = require('./core');
const engine = require('./engine');

const router = express.Router();
const BASES = ['https://data-api.binance.vision', 'https://api.binance.com'];

function telegramId(req) {
  const params = new URLSearchParams(req.get('x-init-data') || '');
  const given = Buffer.from(params.get('hash') || '', 'hex');
  params.delete('hash');
  const check = [...params].map(([k, v]) => `${k}=${v}`).sort().join('\n');
  const secret = crypto.createHmac('sha256', 'WebAppData').update(process.env.TELEGRAM_BOT_TOKEN || process.env.BOT_TOKEN).digest();
  const good = crypto.createHmac('sha256', secret).update(check).digest();
  if (given.length !== good.length || !crypto.timingSafeEqual(given, good)) return null;
  if (Date.now() / 1000 - Number(params.get('auth_date')) > 86400) return null;
  try { return String(JSON.parse(params.get('user')).id); } catch (_) { return null; }
}

const secured = (fn) => async (req, res) => {
  try {
    const id = telegramId(req);
    if (!id) return res.status(401).json({ error: 'unauthorized' });
    const user = await db.getUser(id, { includeSecrets: false });
    if (!user || user.isBlocked) return res.status(403).json({ error: 'forbidden' });
    res.set('Cache-Control', 'no-store').json(await fn(id));
  } catch (e) {
    logger.error(`[App] ${e.message}`);
    res.status(500).json({ error: 'internal' });
  }
};

async function candles(symbol) {
  for (const base of BASES) {
    try {
      const r = await fetch(`${base}/api/v3/klines?symbol=${symbol}USDT&interval=1h&limit=300`, { signal: AbortSignal.timeout(8000) });
      if (r.ok) return (await r.json()).map((x) => ({ time: x[0] / 1000, open: +x[1], high: +x[2], low: +x[3], close: +x[4] }));
    } catch (_) { /* source suivante */ }
  }
  throw new Error('prix indisponibles');
}

router.get('/api/robot', secured(async (id) => {
  const r = await store.get(id);
  const symbol = r ? r.symbol : 'BTC';
  const data = await candles(symbol);
  if (!r) return { symbol, candles: data, robot: null, trades: [] };
  const s = r.state, p = core.PROFILES[r.profile], strategy = s.strategy || 'dca';
  const price = data[data.length - 1].close, value = core.equity(s, price);
  const lines = [];
  if (s.qty) {
    const avg = s.cost / s.qty;
    lines.push({ price: avg, color: '#4c8dff', title: 'Entrée' }, { price: avg * (1 - p.sl), color: '#ff5252', title: 'Stop' });
    if (strategy === 'dca') lines.push({ price: avg * (1 + p.tp), color: '#00e676', title: 'Objectif' });
  }
  const trades = (await store.trades(id, s.startedAt, 200)).map((t) => ({
    time: Math.floor(Date.parse(t.created_at) / 3600000) * 3600, side: t.side, price: Number(t.price),
    reason: t.reason, pnl: t.pnl === null ? null : Number(t.pnl),
  }));
  return { symbol, candles: data, trades, robot: {
    running: r.running, label: `${core.STRATEGIES[strategy]} · ${p.label}`, value, lines,
    perf: (value / s.capital - 1) * 100, invested: s.cost,
  } };
}));

router.post('/api/stop', secured(async (id) => ({ result: await engine.emergencyStop(id) })));

const PAGE = `<!doctype html><html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{margin:0;background:#0d0d14;color:#eee;font-family:sans-serif}header,#list{padding:10px}
#chart{height:52vh}b{font-size:22px}button{width:100%;padding:14px;background:#c62828;color:#fff;border:0;font-size:16px}
#list div{padding:6px 0;border-bottom:1px solid #222;font-size:13px}</style>
<script src="https://telegram.org/js/telegram-web-app.js"></script>
<script src="https://unpkg.com/lightweight-charts@4.2.0/dist/lightweight-charts.standalone.production.js"></script>
</head><body><header><div id="title">Chargement…</div><b id="value"></b> <span id="perf"></span><div id="state"></div></header>
<div id="chart"></div><button id="stop" hidden>Arrêt d’urgence</button><div id="list"></div>
<script src="/app/app.js"></script></body></html>`;

const SCRIPT = `
const tg = window.Telegram.WebApp; tg.ready(); tg.expand();
const $ = (id) => document.getElementById(id);
const chart = LightweightCharts.createChart($('chart'), { autoSize: true,
  layout: { background: { color: '#0d0d14' }, textColor: '#aaa' },
  grid: { vertLines: { color: '#1c1c28' }, horzLines: { color: '#1c1c28' } }, timeScale: { timeVisible: true } });
const series = chart.addCandlestickSeries();
let lines = [];
const sign = (n) => (n >= 0 ? '+' : '') + n.toFixed(2);
async function call(url, method) {
  const r = await fetch(url, { method: method || 'GET', headers: { 'X-Init-Data': tg.initData } });
  if (!r.ok) throw new Error(r.status);
  return r.json();
}
async function refresh() {
  try {
    const d = await call('/api/robot');
    const last = d.candles[d.candles.length - 1].close, digits = last < 1 ? 5 : last < 100 ? 3 : 2;
    series.applyOptions({ priceFormat: { type: 'price', precision: digits, minMove: 1 / 10 ** digits } });
    series.setData(d.candles);
    series.setMarkers(d.trades.filter((t) => t.time >= d.candles[0].time).reverse().map((t) => t.side === 'buy'
      ? { time: t.time, position: 'belowBar', color: '#00e676', shape: 'arrowUp', text: 'Achat' }
      : { time: t.time, position: 'aboveBar', color: '#ff5252', shape: 'arrowDown', text: 'Vente' }));
    lines.forEach((l) => series.removePriceLine(l));
    const r = d.robot;
    lines = r ? r.lines.map((l) => series.createPriceLine(l)) : [];
    $('title').textContent = 'SIMULATION · ' + d.symbol + '/USDT' + (r ? ' · ' + r.label : '');
    $('value').textContent = r ? r.value.toFixed(2) + ' USDT' : '';
    $('perf').textContent = r ? sign(r.perf) + ' %' : '';
    $('perf').style.color = r && r.perf < 0 ? '#ff5252' : '#00e676';
    $('state').textContent = r ? (r.running ? '🟢 Actif' : '⚪ Arrêté') + ' · investi ' + r.invested.toFixed(2) + ' USDT' : 'Crée ton robot avec /robot';
    $('stop').hidden = !(r && r.running);
    $('list').replaceChildren(...d.trades.map((t) => {
      const row = document.createElement('div');
      row.textContent = (t.side === 'buy' ? '🟢 Achat ' : '🔴 Vente ') + t.price + ' · ' + t.reason + (t.pnl === null ? '' : ' · ' + sign(t.pnl) + ' USDT');
      return row;
    }));
  } catch (e) { $('state').textContent = 'Connexion impossible (' + e.message + ')'; }
}
$('stop').onclick = () => tg.showConfirm('Arrêter le robot ?', async (ok) => { if (ok) { await call('/api/stop', 'POST'); refresh(); } });
refresh(); setInterval(refresh, 10000);
`;

router.get('/app', (req, res) => {
  res.set('Content-Security-Policy', "default-src 'none'; script-src 'self' https://telegram.org https://unpkg.com; style-src 'unsafe-inline'; connect-src 'self'; img-src data:");
  res.type('html').send(PAGE);
});
router.get('/app/app.js', (req, res) => res.type('js').send(SCRIPT));

module.exports = router;