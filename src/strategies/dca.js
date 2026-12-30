'use strict';

/**
 * src/strategies/dca.js
 * Nahouri Bot v5.0 — Stratégie DCA (Dollar Cost Averaging)
 *
 * CORRECTIONS v5.0.1 :
 *  - [BUG-01] Chemin indicators corrigé : ../analysis/engines/indicators
 *  - [BUG-02] logger.trade() → logger.info() avec préfixe [DCA TRADE]
 *  - [BUG-03] bal.free?.USDT — balance USDT extraite correctement
 *  - [BUG-04] takeProfitPercent protégé contre undefined/NaN
 *  - [BUG-05] Validation longueur candle minimum avant accès index [4]
 *  - [BUG-06] Guard balance > 0 && tranches > 0 avant division
 *  - [BUG-07] Guard anti-doublon : skip si paire déjà en trade ouvert
 */

const logger = require('../utils/logger');

// [BUG-01 FIX] Chemin corrigé vers le fichier confirmé OK
const { getSignal } = require('../analysis/engines/indicators');

const {
  calcPositionSize,
  calcStopLossATR,
  calcTakeProfit,
  canOpenTrade,
  validateTrade,
} = require('../core/risk-manager');

// ─── DCA Principal ────────────────────────────────────────────────────────────
/**
 * Exécute une passe DCA pour un utilisateur.
 *
 * @param {object} user           — document Firestore utilisateur
 * @param {object} binanceClient  — instance BinanceClient (src/exchanges/binance.js)
 * @param {number} openTradesCount — nombre de trades ouverts actuellement
 * @param {string[]} openSymbols  — paires déjà en trade ouvert (guard anti-doublon)
 * @returns {object|null}          — données du trade créé, ou null si pas d'ordre
 */
async function runDCA(user, binanceClient, openTradesCount, openSymbols = []) {
  try {
    const cfg      = user.tradingConfig || {};
    const symbol   = cfg.defaultPair   || 'BTC/USDT';
    const tranches = parseInt(cfg.tranches) || 3;

    // [BUG-07 FIX] Anti-doublon — ne pas ouvrir un 2e trade sur la même paire
    if (openSymbols.includes(symbol)) {
      logger.info(`[DCA] Skip ${symbol} — trade déjà ouvert sur cette paire`);
      return null;
    }

    // Vérification quota trades ouverts
    if (!canOpenTrade(openTradesCount, cfg.maxOpenTrades)) {
      logger.info(`[DCA] Skip — quota trades ouverts atteint (${openTradesCount}/${cfg.maxOpenTrades})`);
      return null;
    }

    // Récupération balance
    const bal = await binanceClient.getBalance();

    // [BUG-03 FIX] bal.free est un objet {BTC: x, USDT: y, ...} — extraire USDT
    const balance = parseFloat(bal?.free?.USDT ?? bal?.USDT ?? 0);

    // [BUG-06 FIX] Guard balance et tranches avant toute division
    if (balance <= 0) {
      logger.warn(`[DCA] Skip ${symbol} — balance USDT insuffisante (${balance})`);
      return null;
    }
    if (tranches <= 0) {
      logger.warn(`[DCA] Skip ${symbol} — tranches invalides (${tranches})`);
      return null;
    }

    // Candles OHLCV
    const candles = await binanceClient.getOHLCV(symbol, '1h', 100);
    if (!candles || !candles.length) {
      logger.warn(`[DCA] Pas de candles pour ${symbol}`);
      return null;
    }

    // Analyse signal
    const analysis = getSignal(candles);
    if (analysis.signal !== 'BUY') {
      logger.info(`[DCA] Signal non favorable pour ${symbol} : ${analysis.signal}`);
      return null;
    }

    // [BUG-05 FIX] Validation candle avant accès index [4]
    const lastCandle = candles[candles.length - 1];
    if (!Array.isArray(lastCandle) || lastCandle.length < 5) {
      logger.warn(`[DCA] Candle malformé pour ${symbol}`);
      return null;
    }
    const price = parseFloat(lastCandle[4]);
    if (!price || price <= 0) {
      logger.warn(`[DCA] Prix invalide pour ${symbol} : ${price}`);
      return null;
    }

    // Montant par tranche
    const trancheAmt = cfg.defaultAmount
      ? parseFloat(cfg.defaultAmount)
      : parseFloat((balance / tranches).toFixed(2));

    const amount = parseFloat((trancheAmt / price).toFixed(6));

    if (!validateTrade(balance, amount, price)) {
      logger.warn(`[DCA] validateTrade échoué pour ${symbol} — amount: ${amount}, price: ${price}`);
      return null;
    }

    // Stop Loss ATR-based avec fallback
    const sl = calcStopLossATR(candles, price, 'buy');

    // [BUG-04 FIX] takeProfitPercent protégé contre undefined et NaN
    const tpPercent = parseFloat(cfg.takeProfitPercent);
    const tpRatio   = (!isNaN(tpPercent) && tpPercent > 0)
      ? tpPercent / 100
      : undefined; // calcTakeProfit utilisera sa valeur par défaut
    const tp = calcTakeProfit(price, 'buy', tpRatio);

    // [BUG-02 FIX] logger.info() — Winston n'a pas de méthode .trade()
    logger.info(
      `[DCA TRADE] BUY ${symbol} | amount: ${amount} | price: ${price} | SL: ${sl.toFixed(4)} | TP: ${tp.toFixed(4)}`
    );

    // Envoi ordre Binance
    const order = await binanceClient.createOrder(symbol, 'buy', amount);
    if (!order) {
      logger.error(`[DCA] createOrder a retourné null pour ${symbol}`);
      return null;
    }

    return {
      telegramId:     String(user.telegramId),
      userId:         String(user.telegramId), // champ attendu par database.js
      symbol,
      strategy:       'dca',
      side:           'buy',
      amount,
      entryPrice:     price,
      stopLoss:       sl,
      takeProfit:     tp,
      binanceOrderId: order.id,
      status:         'open',
    };

  } catch (e) {
    logger.error(`[DCA] runDCA error: ${e.message}`);
    return null;
  }
}

// ─── Exports ──────────────────────────────────────────────────────────────────
module.exports = { runDCA };