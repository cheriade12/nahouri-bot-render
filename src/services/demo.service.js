'use strict';
// Ancienne démo aléatoire désactivée : remplacée par src/robot.
const noop = async () => null;
module.exports = {
  activateDemoMode: noop, deactivateDemoMode: noop, getDemoStats: noop,
  simulateTrade: async () => ({ error: 'Utilise /robot' }),
  checkDemoExpirations: noop, runDemoEngine: noop, sendDemoTradeNotification: noop, DEMO_CAPITAL: 100,
};