'use strict';

/**
 * src/services/trading.engine.js
 * Nahouri Bot v7.0 — Moteur de trading réel 24h/24
 * v7.0 : DEMO_ONLY_MODE — simulation sans ordres réels si activé
 * v7.0.1 : Notifications enrichies — ouverture ET fermeture, USDT + FCFA, durée position
 * v7.0.2 : Invite automatique Notes & Avis tous les N trades fermés
 */

const logger = require('../utils/logger');
const { db, getGlobalSettings } = require('../storage/database');
const { createUserClient } = require('../exchanges/binance');
const { openTrade, closeTradeFull, isStopLossTriggered, isTakeProfitTriggered } = require('./trade.service');
const { getCommissionRate } = require('./user.service');
const { formatDuration, formatFcfa } = require('../utils/formatter');
const { FX_RATE_FCFA_PER_USDT } = require('../config/constants');

const LOOP_INTERVAL_MS = 60 * 1000;
const AVIS_INVITE_INTERVAL = 10; // invite à laisser un avis tous les 10 trades fermés

let _bot       = null;
let _loopTimer = null;
let _isRunning = false;

function initTradingEngine(bot) {
  _bot = bot;
  if (_isRunning) return;
  _isRunning = true;
  logger.info('[TradingEngine] Moteur de trading réel initialisé ✅');
  _runLoop();
}

function stopTradingEngine() {
  if (_loopTimer) clearTimeout(_loopTimer);
  _isRunning = false;
  logger.info('[TradingEngine] Moteur arrêté');
}

async function _runLoop() {
  if (!_isRunning) return;
  try {
    await _processAllActiveUsers();
  } catch (err) {
    logger.error(`[TradingEngine] Erreur boucle principale: ${err.message}`);
  }
  _loopTimer = setTimeout(_runLoop, LOOP_INTERVAL_MS);
}

async function _processAllActiveUsers() {
  try {
    const snap = await db.collection('users')
      .where('tradingActive', '==', true)
      .where('onboardingDone', '==', true)
      .get();

    if (snap.empty) return;

    // Lire les paramètres globaux une seule fois pour toute la boucle
    const settings = await getGlobalSettings();

    if (settings.demoOnlyMode) {
      logger.info(`[TradingEngine] 🧪 DEMO_ONLY_MODE actif — simulation sans ordres réels`);
    }

    // Vérifier si promo terminée → notifier les users
    if (settings.promoMode && settings.promoEndDate && Date.now() > settings.promoEndDate) {
      await _handlePromoEnd(snap.docs.map(d => d.data()));
    }

    logger.info(`[TradingEngine] ${snap.size} user(s) actif(s) — analyse en cours...`);

    for (const doc of snap.docs) {
      const user = doc.data();
      try {
        await _processUser(user, settings);
      } catch (err) {
        logger.error(`[TradingEngine] Erreur user ${user.telegramId}: ${err.message}`);
      }
      await _sleep(500);
    }
  } catch (err) {
    logger.error(`[TradingEngine] _processAllActiveUsers: ${err.message}`);
  }
}

async function _processUser(user, settings) {
  const { telegramId, activeStrategy, activeSymbol, activeAmount, binanceApiKey, binanceSecretKey, stopLoss, takeProfit, plan } = user;

  if (!binanceApiKey || !binanceSecretKey) {
    logger.warn(`[TradingEngine] User ${telegramId} : clés Binance manquantes — trading arrêté`);
    await _stopUserTrading(telegramId, 'Clés API Binance manquantes');
    return;
  }

  if (!activeStrategy || !activeSymbol || !activeAmount) {
    logger.warn(`[TradingEngine] User ${telegramId} : config incomplète`);
    return;
  }

  let client;
  try {
    client = createUserClient(user);
    const test = await client.testConnection();
    if (!test.success) {
      logger.error(`[TradingEngine] User ${telegramId} : ${test.error}`);
      await _notifyUser(telegramId, `❌ *Erreur connexion Binance*\n\n${test.error}\n\nVérifie tes clés API dans Paramètres.`);
      await _stopUserTrading(telegramId, test.error);
      return;
    }
  } catch (err) {
    logger.error(`[TradingEngine] User ${telegramId} createClient: ${err.message}`);
    return;
  }

  // En mode démo, on utilise un solde virtuel de 1000 USDT
  let availableUSDT;
  if (settings.demoOnlyMode) {
    availableUSDT = 1000;
  } else {
    const balance = await client.getBalance();
    availableUSDT = balance?.free || 0;
    if (availableUSDT < 5) {
      logger.warn(`[TradingEngine] User ${telegramId} : solde insuffisant (${availableUSDT} USDT)`);
      await _notifyUser(telegramId, `⚠️ *Solde insuffisant*\n\nSolde USDT disponible : *${availableUSDT.toFixed(2)} USDT*\n\nMinimum requis : 5 USDT.\nRecharge ton compte Binance.`);
      return;
    }
  }

  const openPositions = await db.collection('trades')
    .where('userId', '==', String(telegramId))
    .where('status', '==', 'open')
    .get();

  for (const posDoc of openPositions.docs) {
    const pos = posDoc.data();
    try {
      await _checkPositionSLTP(client, user, pos, posDoc.id, settings);
    } catch (err) {
      logger.error(`[TradingEngine] SL/TP check ${posDoc.id}: ${err.message}`);
    }
  }

  if (!settings.demoOnlyMode) {
    if (await _checkKillSwitch(telegramId, user)) return;
  }

  const strategyAmount = Math.min(activeAmount, availableUSDT * 0.95);
  if (strategyAmount < 5) return;

  switch (activeStrategy) {
    case 'dca':      await _runDCA(client, user, strategyAmount, settings);      break;
    case 'grid':     await _runGrid(client, user, strategyAmount, settings);     break;
    case 'scalping': await _runScalping(client, user, strategyAmount, settings); break;
    case 'swing':    await _runSwing(client, user, strategyAmount, settings);    break;
    default:
      logger.warn(`[TradingEngine] Stratégie inconnue: ${activeStrategy}`);
  }
}

async function _checkPositionSLTP(client, user, pos, tradeId, settings) {
  const currentPrice = await client.getPrice(pos.symbol);
  if (!currentPrice) return;

  const slTriggered = isStopLossTriggered(pos, currentPrice);
  const tpTriggered = isTakeProfitTriggered(pos, currentPrice);

  if (!slTriggered && !tpTriggered) return;

  const reason = slTriggered ? 'Stop Loss' : 'Take Profit';
  logger.info(`[TradingEngine] ${reason} déclenché | User=${user.telegramId} | ${pos.symbol} @ ${currentPrice}`);

  // En mode démo : simuler la vente sans vrai ordre
  if (!settings.demoOnlyMode) {
    try {
      const qty = pos.amount / pos.entryPrice;
      await client.createOrder(pos.symbol, 'sell', qty);
    } catch (err) {
      logger.error(`[TradingEngine] Vente SL/TP échouée: ${err.message}`);
      return;
    }
  }

  const result = await closeTradeFull(user.telegramId, tradeId, currentPrice, user.plan || 'gratuit');
  if (!result) return;

  const emoji    = result.isWin ? '✅' : '❌';
  const simTag   = settings.demoOnlyMode ? '\n_📊 Trade simulé (mode démo)_' : '';
  const duration = formatDuration(pos.openedAt);
  const pnlFcfa  = formatFcfa(result.pnlUsdt, FX_RATE_FCFA_PER_USDT);
  const netFcfa  = formatFcfa(result.netPnl, FX_RATE_FCFA_PER_USDT);

  await _notifyUser(user.telegramId,
    `${emoji} *Trade fermé — ${reason}*\n\n` +
    `Paire : *${pos.symbol}*\n` +
    `Stratégie : *${pos.strategy?.toUpperCase()}*\n` +
    `Prix entrée : *${pos.entryPrice} USDT*\n` +
    `Prix sortie : *${currentPrice} USDT*\n` +
    `Durée position : *${duration}*\n` +
    `PnL : *${result.pnlUsdt >= 0 ? '+' : ''}${result.pnlUsdt} USDT* (≈ *${pnlFcfa}*)\n` +
    `Commission : *${result.commission} USDT*\n` +
    `Net : *${result.netPnl} USDT* (≈ *${netFcfa}*)` + simTag
  );

  // Invite Notes & Avis tous les N trades fermés (réels et simulés)
  await _maybeInviteReview(user);
}

// ─── Invite automatique Notes & Avis ──────────────────────────────────────────
async function _maybeInviteReview(user) {
  try {
    const fresh = await db.collection('users').doc(String(user.telegramId)).get();
    if (!fresh.exists) return;
    const data  = fresh.data();
    const total = data.totalTrades || 0;

    if (total > 0 && total % AVIS_INVITE_INTERVAL === 0) {
      const lang = data.language === 'en' ? 'en' : 'fr';

      await db.collection('users').doc(String(user.telegramId)).update({ avisSource: 'auto_invite' });

      const text = lang === 'en'
        ? `⭐ *Quick question*\n\nYou've just closed your ${total}th trade with Nahouri Bot! How would you rate your experience so far?`
        : `⭐ *Petite question*\n\nTu viens de clôturer ton ${total}e trade avec Nahouri Bot ! Comment évalues-tu ton expérience jusqu'ici ?`;

      await _notifyUser(user.telegramId, text, {
        reply_markup: { inline_keyboard: [
          [{ text: '⭐',         callback_data: 'avis_rate_1' }],
          [{ text: '⭐⭐',       callback_data: 'avis_rate_2' }],
          [{ text: '⭐⭐⭐',     callback_data: 'avis_rate_3' }],
          [{ text: '⭐⭐⭐⭐',   callback_data: 'avis_rate_4' }],
          [{ text: '⭐⭐⭐⭐⭐', callback_data: 'avis_rate_5' }],
        ]},
      });

      logger.info(`[TradingEngine] Invite Notes & Avis envoyée | User=${user.telegramId} | Trades=${total}`);
    }
  } catch (err) {
    logger.error(`[TradingEngine] _maybeInviteReview: ${err.message}`);
  }
}

async function _runDCA(client, user, amount, settings) {
  try {
    const symbol = user.activeSymbol;
    const lastDCA = user.lastDCAAt ? new Date(user.lastDCAAt) : null;
    const fourHoursAgo = new Date(Date.now() - 4 * 60 * 60 * 1000);
    if (lastDCA && lastDCA > fourHoursAgo) return;

    const price = await client.getPrice(symbol);
    if (!price) return;

    const qty = parseFloat((amount / price).toFixed(6));
    if (qty <= 0) return;

    logger.info(`[DCA] User=${user.telegramId} | ${settings.demoOnlyMode ? '[SIM] ' : ''}Achat ${qty} ${symbol} @ ${price}`);

    // Ordre réel ou simulé
    let order;
    if (settings.demoOnlyMode) {
      order = { id: `SIM_DCA_${Date.now()}`, status: 'filled' };
    } else {
      order = await client.createOrder(symbol, 'buy', qty);
      if (!order) return;
    }

    const slPct = user.stopLoss  || 15;
    const tpPct = user.takeProfit || 30;
    const sl    = parseFloat((price * (1 - slPct / 100)).toFixed(6));
    const tp    = parseFloat((price * (1 + tpPct / 100)).toFixed(6));

    await openTrade(user.telegramId, {
      symbol, side: 'buy', strategy: 'dca',
      amount: qty * price, entryPrice: price,
      stopLoss: sl, takeProfit: tp,
      orderId: order.id,
      isSimulated: settings.demoOnlyMode || false,
    });

    await db.collection('users').doc(String(user.telegramId)).update({
      lastDCAAt: new Date().toISOString(),
    });

    const simTag      = settings.demoOnlyMode ? '\n_📊 Trade simulé — données réelles_' : '';
    const montantUsdt  = qty * price;
    const montantFcfa  = formatFcfa(montantUsdt, FX_RATE_FCFA_PER_USDT, false);
    await _notifyUser(user.telegramId,
      `📉 *DCA — Achat ${settings.demoOnlyMode ? 'simulé' : 'effectué'}*\n\n` +
      `Paire : *${symbol}*\n` +
      `Quantité : *${qty}*\n` +
      `Prix : *${price} USDT*\n` +
      `Montant : *${montantUsdt.toFixed(2)} USDT* (≈ *${montantFcfa}*)\n` +
      `SL : *${sl} USDT* | TP : *${tp} USDT*` + simTag
    );

  } catch (err) {
    logger.error(`[TradingEngine] DCA: ${err.message}`);
  }
}

async function _runGrid(client, user, amount, settings) {
  try {
    const symbol = user.activeSymbol;
    const price  = await client.getPrice(symbol);
    if (!price) return;

    const gridDoc = await db.collection('grid_configs').doc(String(user.telegramId)).get();

    if (!gridDoc.exists) {
      const gridRange = 0.05;
      const levels    = 5;
      const step      = (price * gridRange * 2) / levels;
      const grid      = [];

      for (let i = 0; i <= levels; i++) {
        const levelPrice = parseFloat((price - price * gridRange + step * i).toFixed(6));
        grid.push({ price: levelPrice, filled: false, side: i < levels / 2 ? 'buy' : 'sell' });
      }

      await db.collection('grid_configs').doc(String(user.telegramId)).set({
        symbol, centerPrice: price, grid, amount,
        createdAt: new Date().toISOString(),
      });

      logger.info(`[Grid] Grille créée pour User=${user.telegramId} | Center=${price}`);

      if (!settings.demoOnlyMode) {
        for (const level of grid.filter(l => l.side === 'buy')) {
          const qty = parseFloat((amount / levels / level.price).toFixed(6));
          if (qty > 0) {
            await client.createOrder(symbol, 'buy', qty, level.price);
          }
        }
      }

      const simTag        = settings.demoOnlyMode ? '\n_📊 Simulation — données réelles_' : '';
      const montantNiveau = amount / levels;
      const montantFcfa   = formatFcfa(montantNiveau, FX_RATE_FCFA_PER_USDT, false);
      await _notifyUser(user.telegramId,
        `⚡ *Grid Trading ${settings.demoOnlyMode ? 'simulé' : 'activé'}*\n\n` +
        `Paire : *${symbol}*\n` +
        `Prix central : *${price} USDT*\n` +
        `Niveaux : *${levels}*\n` +
        `Plage : *±5%*\n` +
        `Montant/niveau : *${montantNiveau.toFixed(2)} USDT* (≈ *${montantFcfa}*)` + simTag
      );
      return;
    }

    const gridData = gridDoc.data();
    const grid     = gridData.grid;
    let   updated  = false;

    for (let i = 0; i < grid.length; i++) {
      const level = grid[i];
      if (level.filled) continue;

      const hitBuy  = level.side === 'buy'  && price <= level.price;
      const hitSell = level.side === 'sell' && price >= level.price;

      if (hitBuy || hitSell) {
        const qty = parseFloat((amount / grid.length / level.price).toFixed(6));
        let order;
        if (settings.demoOnlyMode) {
          order = { id: `SIM_GRID_${Date.now()}`, status: 'filled' };
        } else {
          order = await client.createOrder(symbol, level.side, qty);
        }
        if (order) {
          grid[i].filled = true;
          updated = true;

          if (hitBuy) {
            await openTrade(user.telegramId, {
              symbol, side: 'buy', strategy: 'grid',
              amount: qty * level.price, entryPrice: level.price,
              stopLoss: level.price * 0.97, takeProfit: level.price * 1.03,
              orderId: order.id,
              isSimulated: settings.demoOnlyMode || false,
            });
          }

          logger.info(`[Grid] Niveau ${level.side} atteint @ ${level.price} | User=${user.telegramId}`);
        }
      }
    }

    if (updated) {
      await db.collection('grid_configs').doc(String(user.telegramId)).update({ grid });
    }

  } catch (err) {
    logger.error(`[TradingEngine] Grid: ${err.message}`);
  }
}

async function _runScalping(client, user, amount, settings) {
  try {
    const symbol = user.activeSymbol;
    const lastScalp    = user.lastScalpAt ? new Date(user.lastScalpAt) : null;
    const thirtyMinAgo = new Date(Date.now() - 30 * 60 * 1000);
    if (lastScalp && lastScalp > thirtyMinAgo) return;

    const candles = await client.getOHLCV(symbol, '5m', 50);
    if (!candles || candles.length < 20) return;

    const closes = candles.map(c => c[4]);
    const signal = _analyzeSignal(closes);
    if (!signal.shouldTrade) return;

    const price = closes[closes.length - 1];
    const qty   = parseFloat((amount / price).toFixed(6));
    if (qty <= 0) return;

    logger.info(`[Scalping] ${settings.demoOnlyMode ? '[SIM] ' : ''}Signal ${signal.direction} | User=${user.telegramId} | ${symbol} @ ${price}`);

    let order;
    if (settings.demoOnlyMode) {
      order = { id: `SIM_SCALP_${Date.now()}`, status: 'filled' };
    } else {
      order = await client.createOrder(symbol, 'buy', qty);
      if (!order) return;
    }

    const slPct = 2;
    const tpPct = 3;
    const sl    = parseFloat((price * (1 - slPct / 100)).toFixed(6));
    const tp    = parseFloat((price * (1 + tpPct / 100)).toFixed(6));

    await openTrade(user.telegramId, {
      symbol, side: 'buy', strategy: 'scalping',
      amount: qty * price, entryPrice: price,
      stopLoss: sl, takeProfit: tp,
      orderId: order.id,
      isSimulated: settings.demoOnlyMode || false,
    });

    await db.collection('users').doc(String(user.telegramId)).update({
      lastScalpAt: new Date().toISOString(),
    });

    const simTag     = settings.demoOnlyMode ? '\n_📊 Trade simulé — données réelles_' : '';
    const montantUsdt = qty * price;
    const montantFcfa = formatFcfa(montantUsdt, FX_RATE_FCFA_PER_USDT, false);
    await _notifyUser(user.telegramId,
      `🔥 *Scalping — Position ${settings.demoOnlyMode ? 'simulée' : 'ouverte'}*\n\n` +
      `Paire : *${symbol}*\n` +
      `Signal : *${signal.direction}* (RSI: ${signal.rsi?.toFixed(1)})\n` +
      `Prix : *${price} USDT*\n` +
      `Montant : *${montantUsdt.toFixed(2)} USDT* (≈ *${montantFcfa}*)\n` +
      `SL : *${sl}* | TP : *${tp}*` + simTag
    );

  } catch (err) {
    logger.error(`[TradingEngine] Scalping: ${err.message}`);
  }
}

async function _runSwing(client, user, amount, settings) {
  try {
    const symbol    = user.activeSymbol;
    const lastSwing = user.lastSwingAt ? new Date(user.lastSwingAt) : null;
    const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    if (lastSwing && lastSwing > oneDayAgo) return;

    const candles4h = await client.getOHLCV(symbol, '4h', 50);
    if (!candles4h || candles4h.length < 20) return;

    const closes4h = candles4h.map(c => c[4]);
    const signal   = _analyzeSignal(closes4h, true);
    if (!signal.shouldTrade || signal.force < 60) return;

    const price = closes4h[closes4h.length - 1];
    const qty   = parseFloat((amount / price).toFixed(6));
    if (qty <= 0) return;

    logger.info(`[Swing] ${settings.demoOnlyMode ? '[SIM] ' : ''}Signal ${signal.direction} | User=${user.telegramId} | ${symbol} @ ${price}`);

    let order;
    if (settings.demoOnlyMode) {
      order = { id: `SIM_SWING_${Date.now()}`, status: 'filled' };
    } else {
      order = await client.createOrder(symbol, 'buy', qty);
      if (!order) return;
    }

    const slPct = user.stopLoss   || 8;
    const tpPct = user.takeProfit || 20;
    const sl    = parseFloat((price * (1 - slPct / 100)).toFixed(6));
    const tp    = parseFloat((price * (1 + tpPct / 100)).toFixed(6));

    await openTrade(user.telegramId, {
      symbol, side: 'buy', strategy: 'swing',
      amount: qty * price, entryPrice: price,
      stopLoss: sl, takeProfit: tp,
      orderId: order.id,
      isSimulated: settings.demoOnlyMode || false,
    });

    await db.collection('users').doc(String(user.telegramId)).update({
      lastSwingAt: new Date().toISOString(),
    });

    const simTag      = settings.demoOnlyMode ? '\n_📊 Trade simulé — données réelles_' : '';
    const montantUsdt = qty * price;
    const montantFcfa = formatFcfa(montantUsdt, FX_RATE_FCFA_PER_USDT, false);
    await _notifyUser(user.telegramId,
      `📈 *Swing Trading — Position ${settings.demoOnlyMode ? 'simulée' : 'ouverte'}*\n\n` +
      `Paire : *${symbol}*\n` +
      `Signal : *${signal.direction}* (Force: ${signal.force}%)\n` +
      `Prix : *${price} USDT*\n` +
      `Montant : *${montantUsdt.toFixed(2)} USDT* (≈ *${montantFcfa}*)\n` +
      `SL : *${sl}* | TP : *${tp}*\n` +
      `_Durée estimée : 1-7 jours_` + simTag
    );

  } catch (err) {
    logger.error(`[TradingEngine] Swing: ${err.message}`);
  }
}

// ─── Fin de promo — notifier tous les users ───────────────────────────────────
async function _handlePromoEnd(users) {
  try {
    const { updateGlobalSettings } = require('../storage/database');
    await updateGlobalSettings({ promoMode: false, demoOnlyMode: false });
    logger.info('[TradingEngine] Promo terminée — mode normal restauré');

    for (const user of users) {
      try {
        await _notifyUser(user.telegramId,
          `⏰ *La promo lancement est terminée !*\n\n` +
          `Tu as pu voir la performance réelle du bot pendant 72h.\n\n` +
          `🚀 Maintenant connecte tes fonds et trade pour de vrai !\n\n` +
          `👉 Choisis ton plan depuis le menu *Abonnement*`
        );
      } catch (_) {}
    }
  } catch (err) {
    logger.error(`[TradingEngine] _handlePromoEnd: ${err.message}`);
  }
}

function _analyzeSignal(closes, swingMode = false) {
  try {
    const period  = 14;
    const emaFast = swingMode ? 20 : 9;
    const emaSlow = swingMode ? 50 : 21;

    if (closes.length < emaSlow) return { shouldTrade: false };

    const rsi      = _calcRSI(closes, period);
    const emaF     = _calcEMA(closes, emaFast);
    const emaS     = _calcEMA(closes, emaSlow);
    const momentum = ((closes[closes.length - 1] - closes[closes.length - 6]) / closes[closes.length - 6]) * 100;

    const rsiOversold    = rsi < 35;
    const emaGoldenCross = emaF > emaS;
    const positiveM      = momentum > 0.5;

    let shouldTrade = false, direction = null, force = 0;

    if (rsiOversold && emaGoldenCross && positiveM) {
      shouldTrade = true; direction = 'BUY';
      force = Math.round(((35 - rsi) / 35 * 40) + (positiveM ? 30 : 0) + (emaGoldenCross ? 30 : 0));
    } else if (rsiOversold && positiveM) {
      shouldTrade = !swingMode; direction = 'BUY';
      force = Math.round(((35 - rsi) / 35 * 50) + 20);
    }

    force = Math.min(100, Math.max(0, force));
    return { shouldTrade, direction, rsi, force, momentum };
  } catch (err) {
    logger.error(`[TradingEngine] _analyzeSignal: ${err.message}`);
    return { shouldTrade: false };
  }
}

function _calcRSI(closes, period = 14) {
  if (closes.length < period + 1) return 50;
  let gains = 0, losses = 0;
  for (let i = closes.length - period; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff > 0) gains += diff;
    else losses += Math.abs(diff);
  }
  const avgGain = gains / period;
  const avgLoss = losses / period;
  if (avgLoss === 0) return 100;
  return 100 - (100 / (1 + avgGain / avgLoss));
}

function _calcEMA(closes, period) {
  if (closes.length < period) return closes[closes.length - 1];
  const k   = 2 / (period + 1);
  let   ema = closes.slice(0, period).reduce((a, b) => a + b) / period;
  for (let i = period; i < closes.length; i++) {
    ema = closes[i] * k + ema * (1 - k);
  }
  return ema;
}

async function _checkKillSwitch(telegramId, user) {
  try {
    const initialBalance = user.initialBalance || 0;
    if (!initialBalance) return false;
    const client   = createUserClient(user);
    const current  = await client.getTotalPortfolioValue();
    const drawdown = ((initialBalance - current) / initialBalance) * 100;
    if (drawdown >= 15) {
      logger.warn(`[TradingEngine] Kill Switch | User=${telegramId} | Drawdown=${drawdown.toFixed(1)}%`);
      await _stopUserTrading(telegramId, `Kill Switch : drawdown de ${drawdown.toFixed(1)}%`);
      await _notifyUser(telegramId,
        `🛑 *Kill Switch activé*\n\n` +
        `Drawdown : *${drawdown.toFixed(1)}%* (seuil 15%)\n\n` +
        `Le trading a été arrêté automatiquement pour protéger ton capital.\n` +
        `Reconnecte-toi depuis le menu pour reprendre.`
      );
      return true;
    }
    return false;
  } catch (err) {
    logger.error(`[TradingEngine] _checkKillSwitch: ${err.message}`);
    return false;
  }
}

async function _stopUserTrading(telegramId, reason) {
  try {
    await db.collection('users').doc(String(telegramId)).update({
      tradingActive:     false,
      activeStrategy:    null,
      tradingStoppedAt:  new Date().toISOString(),
      tradingStopReason: reason,
    });
  } catch (err) {
    logger.error(`[TradingEngine] _stopUserTrading: ${err.message}`);
  }
}

async function _notifyUser(telegramId, message, extra = {}) {
  try {
    if (!_bot) return;
    await _bot.telegram.sendMessage(telegramId, message, { parse_mode: 'Markdown', ...extra });
  } catch (err) {
    logger.warn(`[TradingEngine] _notifyUser ${telegramId}: ${err.message}`);
  }
}

function _sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

module.exports = { initTradingEngine, stopTradingEngine };