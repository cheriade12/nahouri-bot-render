'use strict';

/**
 * src/strategies/grid.strategy.js
 * Nahouri Bot v6.0 — Stratégie Grid Trading
 *
 * Principe :
 * - Créer une grille d'ordres buy/sell autour du prix courant
 * - Achète quand le prix descend, vend quand il monte
 * - Profite de la volatilité dans une range de prix
 * - Reset automatique si le prix sort de la grille
 */

const logger = require('../utils/logger');
const { db } = require('../storage/database');
const { openTrade } = require('../services/trade.service');

const GRID_LEVELS   = 6;    // Nombre de niveaux de chaque côté
const GRID_RANGE    = 0.06; // ±6% autour du prix central
const MIN_PROFIT_PCT = 0.3; // Profit minimum par trade 0.3%

// ─── Exécuter une itération Grid ─────────────────────────────────────────────
async function runGrid(client, user, amount) {
  const { telegramId, activeSymbol } = user;
  const symbol = activeSymbol || 'BTC/USDT';

  try {
    const price = await client.getPrice(symbol);
    if (!price || price <= 0) return { action: 'skip', reason: 'price_unavailable' };

    // Vérifier si une grille existe
    const gridRef = db.collection('grid_configs').doc(String(telegramId));
    const gridDoc = await gridRef.get();

    if (!gridDoc.exists) {
      return await _createGrid(client, user, symbol, price, amount, gridRef);
    }

    return await _checkGrid(client, user, symbol, price, amount, gridDoc, gridRef);

  } catch (err) {
    logger.error(`[Grid] runGrid User=${telegramId}: ${err.message}`);
    return { action: 'error', reason: err.message };
  }
}

// ─── Créer une nouvelle grille ────────────────────────────────────────────────
async function _createGrid(client, user, symbol, price, amount, gridRef) {
  const { telegramId } = user;

  const step        = (price * GRID_RANGE * 2) / (GRID_LEVELS * 2);
  const amountLevel = amount / GRID_LEVELS;
  const grid        = [];

  // Créer les niveaux buy (en dessous du prix)
  for (let i = 1; i <= GRID_LEVELS; i++) {
    const levelPrice = parseFloat((price - step * i).toFixed(8));
    grid.push({
      level:    -i,
      price:    levelPrice,
      side:     'buy',
      amount:   amountLevel,
      filled:   false,
      orderId:  null,
    });
  }

  // Créer les niveaux sell (au dessus du prix)
  for (let i = 1; i <= GRID_LEVELS; i++) {
    const levelPrice = parseFloat((price + step * i).toFixed(8));
    grid.push({
      level:   i,
      price:   levelPrice,
      side:    'sell',
      amount:  amountLevel,
      filled:  false,
      orderId: null,
    });
  }

  // Placer les ordres limit buy
  const orders = [];
  for (const level of grid.filter(l => l.side === 'buy')) {
    const qty = parseFloat((level.amount / level.price).toFixed(8));
    if (qty > 0) {
      const order = await client.createOrder(symbol, 'buy', qty, level.price);
      if (order) {
        level.orderId = order.id;
        orders.push(order);
      }
    }
    await _sleep(200);
  }

  // Sauvegarder la config en Firebase
  const gridData = {
    telegramId:   String(telegramId),
    symbol,
    centerPrice:  price,
    rangePercent: GRID_RANGE * 100,
    levels:       GRID_LEVELS,
    step,
    amountLevel,
    totalAmount:  amount,
    grid,
    ordersPlaced: orders.length,
    createdAt:    new Date().toISOString(),
    updatedAt:    new Date().toISOString(),
  };

  await gridRef.set(gridData);

  logger.info(`[Grid] ✅ Grille créée | User=${telegramId} | Center=${price} | ${orders.length} ordres placés`);

  return {
    action:       'grid_created',
    centerPrice:  price,
    levels:       GRID_LEVELS,
    ordersPlaced: orders.length,
    rangePercent: GRID_RANGE * 100,
  };
}

// ─── Vérifier et gérer une grille existante ───────────────────────────────────
async function _checkGrid(client, user, symbol, price, amount, gridDoc, gridRef) {
  const { telegramId } = user;
  const gridData       = gridDoc.data();
  const { centerPrice, grid, rangePercent } = gridData;

  // Vérifier si le prix est sorti de la grille (reset)
  const upperBound = centerPrice * (1 + GRID_RANGE * 1.5);
  const lowerBound = centerPrice * (1 - GRID_RANGE * 1.5);

  if (price > upperBound || price < lowerBound) {
    logger.info(`[Grid] Prix hors grille | User=${telegramId} | Price=${price} | Range=[${lowerBound.toFixed(2)}, ${upperBound.toFixed(2)}]`);
    await gridRef.delete();
    return await _createGrid(client, user, symbol, price, amount, gridRef);
  }

  // Vérifier les ordres remplis et replacer les niveaux opposés
  let updated = false;

  for (let i = 0; i < grid.length; i++) {
    const level = grid[i];
    if (level.filled) continue;

    // Vérifier si le niveau est atteint
    const hitBuy  = level.side === 'buy'  && price <= level.price;
    const hitSell = level.side === 'sell' && price >= level.price;

    if (!hitBuy && !hitSell) continue;

    // Vérifier l'ordre sur Binance
    if (level.orderId) {
      const order = await client.getOrder(level.orderId, symbol);
      if (!order || order.status !== 'closed') continue;
    }

    grid[i].filled = true;
    updated = true;

    logger.info(`[Grid] Niveau ${level.side} @ ${level.price} rempli | User=${telegramId}`);

    if (hitBuy) {
      // Achat rempli → placer un sell au niveau supérieur
      const sellPrice = parseFloat((level.price * (1 + MIN_PROFIT_PCT / 100 * 2)).toFixed(8));
      const qty       = parseFloat((level.amount / level.price).toFixed(8));

      const sellOrder = await client.createOrder(symbol, 'sell', qty, sellPrice);

      await openTrade(telegramId, {
        symbol, side: 'buy', strategy: 'grid',
        amount: level.amount, entryPrice: level.price,
        stopLoss:   parseFloat((level.price * 0.97).toFixed(8)),
        takeProfit: sellPrice,
        orderId: level.orderId,
      });

      if (sellOrder) {
        // Ajouter le niveau sell correspondant
        grid.push({
          level:   `sell_${level.level}`,
          price:   sellPrice,
          side:    'sell',
          amount:  level.amount,
          filled:  false,
          orderId: sellOrder.id,
        });
      }
    }
  }

  if (updated) {
    await gridRef.update({ grid, updatedAt: new Date().toISOString() });
  }

  return { action: 'grid_checked', price, updated };
}

// ─── Supprimer la grille d'un utilisateur ────────────────────────────────────
async function deleteGrid(client, telegramId, symbol) {
  try {
    const gridDoc = await db.collection('grid_configs').doc(String(telegramId)).get();
    if (!gridDoc.exists) return;

    const { grid } = gridDoc.data();

    // Annuler tous les ordres ouverts
    for (const level of grid.filter(l => !l.filled && l.orderId)) {
      try {
        await client.cancelOrder(level.orderId, symbol);
        await _sleep(100);
      } catch (_) {}
    }

    await db.collection('grid_configs').doc(String(telegramId)).delete();
    logger.info(`[Grid] Grille supprimée | User=${telegramId}`);
  } catch (err) {
    logger.error(`[Grid] deleteGrid: ${err.message}`);
  }
}

function _sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

module.exports = { runGrid, deleteGrid };