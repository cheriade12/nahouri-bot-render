'use strict';
const ALL = ['BTC', 'ETH', 'BNB', 'SOL', 'XRP', 'ADA'];
const FULL = ['dca', 'grid', 'trend', 'reversion'];
const PLANS = {
  gratuit: { id: 'gratuit', label: '🆓 Gratuit', priceFcfa: 0, stars: 0, maxPairs: 1, symbols: ['BTC'], strategies: ['dca'], backtest: false,
    features: ['Robot DCA en simulation sur BTC', 'Signaux', 'Protections du capital'] },
  standard: { id: 'standard', label: '⭐ Standard', priceFcfa: 3000, stars: 250, maxPairs: 3, symbols: ['BTC', 'ETH', 'BNB'], strategies: ['dca', 'grid'], backtest: false,
    features: ['Robot en simulation sur BTC, ETH, BNB', 'Stratégies DCA et Grid'] },
  vip: { id: 'vip', label: '👑 VIP', priceFcfa: 7000, stars: 550, maxPairs: 6, symbols: ALL, strategies: FULL, backtest: true,
    features: ['6 cryptos', '4 stratégies', 'Test sur 6 mois d’historique'] },
  haute_gamme: { id: 'haute_gamme', label: '🚀 Haute Gamme', priceFcfa: 12000, stars: 0, maxPairs: 6, symbols: ALL, strategies: FULL, backtest: true,
    features: [] },
};
const PLAN_IDS = Object.keys(PLANS);
const isValidPlan = (id) => PLAN_IDS.includes(id);
const planOrDefault = (id) => PLANS[id] || PLANS.gratuit;
const COMMISSION_CHARGED = false;
module.exports = { PLANS, PLAN_IDS, isValidPlan, planOrDefault, COMMISSION_CHARGED };