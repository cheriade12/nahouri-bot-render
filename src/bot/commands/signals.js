'use strict';
const { show, kb, MENU_BTN } = require('../ui');
const { market, SYMBOLS } = require('../../robot/market');
const btn = (text, callback_data) => ({ text, callback_data });
const NOTE = '\n\n_Indication technique, pas un conseil. Risque de perte._';
const line = (s, m) => `*${s}* ${m.price} USDT · RSI ${m.rsi.toFixed(0)} · ${m.ema50 >= m.ema200 ? '📈 haussier' : '📉 baissier'}`;

async function signalsCommand(ctx) {
  return show(ctx, '📡 *Signaux* (bougies 1 h)' + NOTE, kb([
    SYMBOLS.slice(0, 3).map((s) => btn(s, `signals_${s}`)), SYMBOLS.slice(3).map((s) => btn(s, `signals_${s}`)),
    [btn('Scanner', 'signals_scanner')], MENU_BTN]));
}
async function handleSignalCallback(ctx) {
  const code = String(ctx.callbackQuery?.data || '').replace(/^signals_?/, '');
  const list = code === 'scanner' ? SYMBOLS : SYMBOLS.filter((s) => s === code);
  if (!list.length) return signalsCommand(ctx);
  const res = await Promise.allSettled(list.map(market));
  const text = res.map((r, i) => r.status === 'fulfilled' ? line(list[i], r.value) : `${list[i]} : indisponible`).join('\n');
  return show(ctx, text + NOTE, kb([[btn('◀️ Paires', 'signals_main')], MENU_BTN]));
}
module.exports = { signalsCommand, handleSignalCallback };