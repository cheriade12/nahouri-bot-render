'use strict';
const crypto = require('crypto');
const express = require('express');
const logger = require('../utils/logger');
const db = require('../storage/database');
const store = require('./store');
const core = require('./core');
const engine = require('./engine');
const keys = require('./keys');
const exchange = require('./exchange');

const router = express.Router();
const BASES = ['https://data-api.binance.vision', 'https://api.binance.com'];
const MODES = ['testnet', 'live'];
const userError = (message) => Object.assign(new Error(message), { user: true });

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
    if (!id) return res.status(401).json({ error: 'Session expirée, rouvre l’application.' });
    const user = await db.getUser(id, { includeSecrets: false });
    if (!user || user.isBlocked) return res.status(403).json({ error: 'Accès refusé.' });
    res.set('Cache-Control', 'no-store').json(await fn(id, req));
  } catch (e) {
    logger.error(`[App] ${e.message}`);
    res.status(e.user ? 400 : 500).json({ error: e.user ? e.message : 'Erreur serveur.' });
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
  const value = core.equity(s, data[data.length - 1].close);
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
    running: r.running, mode: s.mode === 'testnet' ? 'TESTNET' : 'SIMULATION',
    label: `${core.STRATEGIES[strategy]} · ${p.label}`, value, lines,
    perf: (value / s.capital - 1) * 100, invested: s.cost,
  } };
}));

router.post('/api/stop', secured(async (id) => ({ result: await engine.emergencyStop(id) })));

router.get('/api/account', secured(async (id) => {
  const accounts = [];
  for (const mode of MODES) {
    const creds = await keys.get(id, mode);
    if (!creds) continue;
    try { accounts.push({ mode, balances: await exchange.balances(mode, creds) }); }
    catch (e) { accounts.push({ mode, error: e.message }); }
  }
  return { accounts };
}));

router.post('/api/keys', express.json({ limit: '2kb' }), secured(async (id, req) => {
  const { mode, key, secret } = req.body || {};
  const format = /^[A-Za-z0-9]{40,80}$/;
  if (!MODES.includes(mode) || !format.test(key || '') || !format.test(secret || '')) throw userError('Format de clé invalide.');
  const creds = { key, secret };
  try {
    if (mode === 'live') await exchange.checkLiveKey(creds);
    await exchange.balances(mode, creds);
  } catch (e) { throw userError(e.message); }
  await keys.save(id, mode, key, secret);
  await db.updateUser(id, { binanceConnected: true });
  return { ok: true };
}));

const PAGE = `<!doctype html><html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{margin:0;background:#0d0d14;color:#eee;font-family:sans-serif}header,#list,section{padding:10px}
#chart{height:48vh}b{font-size:22px}button,input,select{box-sizing:border-box;width:100%;padding:12px;margin:4px 0;font-size:15px;border:0}
button{background:#1565c0;color:#fff}#stop{background:#c62828}#list div,#account div{padding:6px 0;border-bottom:1px solid #222;font-size:13px}</style>
<script src="https://telegram.org/js/telegram-web-app.js"></script>
<script src="https://unpkg.com/lightweight-charts@4.2.0/dist/lightweight-charts.standalone.production.js"></script>
</head><body><header><div id="title">Chargement…</div><b id="value"></b> <span id="perf"></span><div id="state"></div></header>
<div id="chart"></div><button id="stop" hidden>Arrêt d’urgence</button><div id="list"></div>
<section><h3>Mon Binance</h3><div id="account"></div>
<select id="mode"><option value="testnet">Testnet (argent fictif)</option><option value="live">Compte réel (solde en lecture)</option></select>
<input id="key" placeholder="Clé API" autocomplete="off"><input id="secret" type="password" placeholder="Clé secrète" autocomplete="off">
<button id="save">Connecter</button><div id="msg"></div></section>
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
const line = (text) => { const d = document.createElement('div'); d.textContent = text; return d; };
async function call(url, method, body) {
  const headers = { 'X-Init-Data': tg.initData };
  if (body) headers['Content-Type'] = 'application/json';
  const r = await fetch(url, { method: method || 'GET', headers, body: body && JSON.stringify(body) });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || r.status);
  return data;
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
    $('title').textContent = (r ? r.mode + ' · ' : '') + d.symbol + '/USDT' + (r ? ' · ' + r.label : '');
    $('value').textContent = r ? r.value.toFixed(2) + ' USDT' : '';
    $('perf').textContent = r ? sign(r.perf) + ' %' : '';
    $('perf').style.color = r && r.perf < 0 ? '#ff5252' : '#00e676';
    $('state').textContent = r ? (r.running ? '🟢 Actif' : '⚪ Arrêté') + ' · investi ' + r.invested.toFixed(2) + ' USDT' : 'Crée ton robot avec /robot';
    $('stop').hidden = !(r && r.running);
    $('list').replaceChildren(...d.trades.map((t) => line((t.side === 'buy' ? '🟢 Achat ' : '🔴 Vente ') + t.price + ' · ' + t.reason + (t.pnl === null ? '' : ' · ' + sign(t.pnl) + ' USDT'))));
  } catch (e) { $('state').textContent = e.message; }
}
async function account() {
  try {
    const d = await call('/api/account');
    $('account').replaceChildren(...d.accounts.map((a) => line((a.mode === 'testnet' ? 'Testnet : ' : 'Réel : ') +
      (a.error || a.balances.map((b) => b.total + ' ' + b.asset).join(' · ') || 'solde vide'))));
  } catch (e) { $('account').textContent = e.message; }
}
$('save').onclick = async () => {
  $('msg').textContent = 'Vérification…';
  try {
    await call('/api/keys', 'POST', { mode: $('mode').value, key: $('key').value.trim(), secret: $('secret').value.trim() });
    $('key').value = ''; $('secret').value = ''; $('msg').textContent = '✅ Connecté'; account();
  } catch (e) { $('msg').textContent = e.message; }
};
$('stop').onclick = () => tg.showConfirm('Arrêter le robot ?', async (ok) => { if (ok) { await call('/api/stop', 'POST'); refresh(); } });
refresh(); account(); setInterval(refresh, 10000);
`;

router.get('/app', (req, res) => {
  res.set('Content-Security-Policy', "default-src 'none'; script-src 'self' https://telegram.org https://unpkg.com; style-src 'unsafe-inline'; connect-src 'self'; img-src data:");
  res.type('html').send(PAGE);
});
router.get('/app/app.js', (req, res) => res.type('js').send(SCRIPT));

module.exports = router;