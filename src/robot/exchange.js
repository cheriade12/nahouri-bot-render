'use strict';
// Binance signé. Les ordres ne partent QUE sur le Testnet : aucune fonction d'ordre réel.
const crypto = require('crypto');
const BASE = { testnet: 'https://testnet.binance.vision', live: 'https://api.binance.com' };

async function call(mode, keys, method, path, params = {}) {
  const query = new URLSearchParams({ ...params, recvWindow: '10000', timestamp: String(Date.now()) }).toString();
  const signature = crypto.createHmac('sha256', keys.secret).update(query).digest('hex');
  const res = await fetch(`${BASE[mode]}${path}?${query}&signature=${signature}`,
    { method, headers: { 'X-MBX-APIKEY': keys.key }, signal: AbortSignal.timeout(10000) });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = new Error(body.msg || `HTTP ${res.status}`);
    error.rejected = res.status >= 400 && res.status < 500 && res.status !== 408 && body.code !== -1007;
    throw error;
  }
  return body;
}

async function balances(mode, keys) {
  const account = await call(mode, keys, 'GET', '/api/v3/account');
  const wanted = ['USDT', 'BTC', 'ETH', 'BNB', 'SOL', 'XRP', 'ADA'];
  return account.balances.map((b) => ({ asset: b.asset, total: Number(b.free) + Number(b.locked) }))
    .filter((b) => b.total > 0 && wanted.includes(b.asset));
}

async function checkLiveKey(keys) {
  const r = await call('live', keys, 'GET', '/sapi/v1/account/apiRestrictions');
  if (r.enableWithdrawals || r.enableInternalTransfer || r.permitsUniversalTransfer) {
    throw new Error('Clé refusée : désactive les retraits et les transferts sur Binance.');
  }
}

async function roundQty(symbol, qty) {
  const res = await fetch(`${BASE.testnet}/api/v3/exchangeInfo?symbol=${symbol}`, { signal: AbortSignal.timeout(10000) });
  const info = await res.json();
  const step = info.symbols[0].filters.find((f) => f.filterType === 'LOT_SIZE').stepSize;
  const d = Math.max(0, Math.round(-Math.log10(Number(step))));
  return (Math.floor(qty * 10 ** d + 1e-6) / 10 ** d).toFixed(d);
}

async function testnetOrder(keys, symbol, side, amount, clientId) {
  const params = { symbol, side, type: 'MARKET', newClientOrderId: clientId, newOrderRespType: 'FULL' };
  try {
    if (side === 'BUY') params.quoteOrderQty = amount.toFixed(2);
    else params.quantity = await roundQty(symbol, amount);
  } catch (e) { e.rejected = true; throw e; }
  let order;
  try {
    order = await call('testnet', keys, 'POST', '/api/v3/order', params);
  } catch (e) {
    if (e.rejected) throw e;
    order = await call('testnet', keys, 'GET', '/api/v3/order', { symbol, origClientOrderId: clientId }).catch(() => null);
    if (!order || order.status !== 'FILLED') { e.rejected = false; throw e; }
  }
  const qty = Number(order.executedQty), quote = Number(order.cummulativeQuoteQty);
  if (!qty) throw Object.assign(new Error('ordre non exécuté'), { rejected: true });
  const fee = (asset) => (order.fills || []).filter((f) => f.commissionAsset === asset).reduce((a, f) => a + Number(f.commission), 0);
  return { qty, quote, baseFee: fee(symbol.replace('USDT', '')), quoteFee: fee('USDT') };
}

module.exports = { balances, checkLiveKey, testnetOrder };