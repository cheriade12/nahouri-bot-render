'use strict';

// src/utils/keyboard.js — Nahouri Bot v8.0

const ADMIN_URL    = 'https://t.me/NahouriAdmin';
const WHATSAPP_URL = 'https://wa.me/22674512280?text=Bonjour%2C%20j%27ai%20besoin%20d%27aide%20avec%20Nahouri%20Bot';

function kb(rows) {
  return { reply_markup: { inline_keyboard: rows } };
}

// ─── Menu principal ───────────────────────────────────────────────────────────
function mainKeyboard(plan, lang = 'fr') {
  return kb([
    [
      { text: lang === 'en' ? '📊 Dashboard'  : '📊 Dashboard',    callback_data: 'dashboard'     },
      { text: lang === 'en' ? '🤖 Trading'    : '🤖 Trading',      callback_data: 'start_trading' },
    ],
    [
      { text: lang === 'en' ? '💼 Portfolio'  : '💼 Portfolio',    callback_data: 'portfolio'  },
      { text: lang === 'en' ? '📡 Signals'    : '📡 Signaux',      callback_data: 'signals'    },
    ],
    [
      { text: lang === 'en' ? '⚙️ Settings'   : '⚙️ Paramètres',  callback_data: 'settings'     },
      { text: lang === 'en' ? '💡 Plans'      : '💡 Plans',        callback_data: 'subscription' },
    ],
    [
      { text: lang === 'en' ? '🧰 Tools'      : '🧰 Outils',      callback_data: 'outils'    },
      { text: lang === 'en' ? '👥 Affiliate'  : '👥 Affiliation', callback_data: 'affiliate' },
    ],
    [
      { text: lang === 'en' ? '🏆 Tournament' : '🏆 Tournoi',      callback_data: 'tournament' },
      { text: lang === 'en' ? '💰 Buy USDT'   : '💰 Acheter USDT', callback_data: 'fiat_buy'   },
    ],
    [
      { text: '💬 Telegram Support', url: ADMIN_URL    },
      { text: '📱 WhatsApp',         url: WHATSAPP_URL },
    ],
  ]);
}

function getMainKeyboard(plan, isAdmin, lang) { return mainKeyboard(plan, lang); }
function getMainMenu(plan, isAdmin, lang)     { return mainKeyboard(plan, lang); }

// ─── Retour générique ─────────────────────────────────────────────────────────
function getBackKeyboard(backAction, lang = 'fr') {
  return kb([
    [{ text: lang === 'en' ? '◀️ Back' : '◀️ Retour', callback_data: backAction || 'main_menu' }],
    [{ text: lang === 'en' ? '🏠 Menu' : '🏠 Menu',   callback_data: 'main_menu'               }],
  ]);
}

// ─── Plans d'abonnement ───────────────────────────────────────────────────────
function getSubPlansMenu(currentPlan, lang = 'fr') {
  const check = (plan) => currentPlan === plan ? ' ✅' : '';
  return kb([
    [{ text: `🆓 ${lang === 'en' ? 'Free' : 'Gratuit'} — 0 FCFA — ${lang === 'en' ? 'FULL access' : 'Accès COMPLET'}${check('gratuit')}`,
       callback_data: 'plan_gratuit' }],
    [{ text: `⭐ Standard — 3 000 FCFA/${lang === 'en' ? 'mo' : 'mois'} — 4%${check('standard')}`,
       callback_data: 'upgrade_standard' }],
    [{ text: `👑 VIP — 7 000 FCFA/${lang === 'en' ? 'mo' : 'mois'} — 1%${check('vip')}`,
       callback_data: 'upgrade_vip' }],
    [{ text: `🚀 ${lang === 'en' ? 'High End' : 'Haute Gamme'} — 12 000 FCFA/${lang === 'en' ? 'mo' : 'mois'} — 0%${check('haute_gamme')}`,
       callback_data: 'upgrade_haute_gamme' }],
    [
      { text: '💬 Telegram', url: ADMIN_URL    },
      { text: '📱 WhatsApp', url: WHATSAPP_URL },
    ],
    [{ text: '🏠 Menu', callback_data: 'main_menu' }],
  ]);
}

function getSubscriptionKeyboard(currentPlan, lang) {
  return getSubPlansMenu(currentPlan, lang);
}

// ─── Stratégies ───────────────────────────────────────────────────────────────
function getStrategiesKeyboard(plan, lang = 'fr') {
  const rows = [
    [{ text: '📉 DCA',          callback_data: 'strategy_dca'      }],
    [{ text: '⚡ Grid Trading', callback_data: 'strategy_grid'     }],
    [{ text: '🔥 Scalping IA',  callback_data: 'strategy_scalping' }],
    [{ text: '📈 Swing Trading',callback_data: 'strategy_swing'    }],
  ];
  if (plan === 'haute_gamme') {
    rows.push([{ text: '🤝 Copy Trading', callback_data: 'strategy_copy' }]);
  }
  rows.push([{ text: '🏠 Menu', callback_data: 'main_menu' }]);
  return kb(rows);
}

// ─── Symboles ─────────────────────────────────────────────────────────────────
function getSymbolKeyboard() {
  return kb([
    [
      { text: '🔴 BTC/USDT', callback_data: 'symbol_BTC_USDT' },
      { text: '🟡 ETH/USDT', callback_data: 'symbol_ETH_USDT' },
    ],
    [
      { text: '🟢 BNB/USDT', callback_data: 'symbol_BNB_USDT' },
      { text: '🔵 SOL/USDT', callback_data: 'symbol_SOL_USDT' },
    ],
    [
      { text: '🔷 XRP/USDT', callback_data: 'symbol_XRP_USDT' },
      { text: '🟣 ADA/USDT', callback_data: 'symbol_ADA_USDT' },
    ],
    [{ text: '◀️ Retour', callback_data: 'select_strategy' }],
  ]);
}

// ─── Confirmation ─────────────────────────────────────────────────────────────
function getConfirmKeyboard(confirmCb, cancelCb, lang = 'fr') {
  return kb([[
    { text: lang === 'en' ? '✅ Confirm' : '✅ Confirmer', callback_data: confirmCb },
    { text: lang === 'en' ? '❌ Cancel'  : '❌ Annuler',   callback_data: cancelCb  },
  ]]);
}

// ─── Dashboard ────────────────────────────────────────────────────────────────
function getDashboardKeyboard(lang = 'fr') {
  return kb([
    [
      { text: lang === 'en' ? '📈 Performance'   : '📈 Performances',   callback_data: 'dashboard_perf'    },
      { text: lang === 'en' ? '💰 Balance'       : '💰 Solde',          callback_data: 'dashboard_balance' },
    ],
    [
      { text: lang === 'en' ? '🤖 Active trades' : '🤖 Trades actifs',  callback_data: 'dashboard_trades'  },
      { text: lang === 'en' ? '📊 Statistics'    : '📊 Statistiques',   callback_data: 'dashboard_stats'   },
    ],
    [
      { text: lang === 'en' ? '🔥 Bot perf'      : '🔥 Perf. du Bot',   callback_data: 'dashboard_botperf' },
      { text: lang === 'en' ? '🔄 Refresh'       : '🔄 Actualiser',     callback_data: 'dashboard_main'    },
    ],
    [
      { text: lang === 'en' ? '🧪 Demo Mode'     : '🧪 Mode Demo',      callback_data: 'demo_activate' },
      { text: '🏆 Leaderboard',                                           callback_data: 'leaderboard'   },
    ],
    [
      { text: lang === 'en' ? '💸 Withdraw'      : '💸 Retirer gains',  callback_data: 'withdrawal_start' },
    ],
    [{ text: '🏠 Menu', callback_data: 'main_menu' }],
  ]);
}

// ─── Portfolio ────────────────────────────────────────────────────────────────
function getPortfolioKeyboard(lang = 'fr') {
  return kb([
    [
      { text: lang === 'en' ? '📂 Open positions' : '📂 Positions ouvertes', callback_data: 'portfolio_open'    },
      { text: lang === 'en' ? '📜 History'        : '📜 Historique',          callback_data: 'portfolio_history' },
    ],
    [
      { text: lang === 'en' ? '💹 Global P&L'    : '💹 P&L global',          callback_data: 'portfolio_pnl'  },
      { text: lang === 'en' ? '🔄 Refresh'       : '🔄 Actualiser',           callback_data: 'portfolio_main' },
    ],
    [{ text: '🏠 Menu', callback_data: 'main_menu' }],
  ]);
}

// ─── Signaux ──────────────────────────────────────────────────────────────────
function getSignalsKeyboard() {
  return kb([
    [
      { text: '🔴 BTC/USDT', callback_data: 'signals_BTC' },
      { text: '🟡 ETH/USDT', callback_data: 'signals_ETH' },
    ],
    [
      { text: '🟢 BNB/USDT', callback_data: 'signals_BNB' },
      { text: '🔵 SOL/USDT', callback_data: 'signals_SOL' },
    ],
    [
      { text: '🔷 XRP/USDT', callback_data: 'signals_XRP' },
      { text: '🟣 ADA/USDT', callback_data: 'signals_ADA' },
    ],
    [{ text: '📡 Scanner toutes', callback_data: 'signals_scanner' }],
    [{ text: '🔄 Actualiser',     callback_data: 'signals_main'    }],
    [{ text: '🏠 Menu',           callback_data: 'main_menu'       }],
  ]);
}

// ─── Outils ───────────────────────────────────────────────────────────────────
function getOutilsKeyboard(lang = 'fr') {
  return kb([
    [
      { text: lang === 'en' ? '🧪 Demo Mode'   : '🧪 Mode Demo',    callback_data: 'demo_activate' },
      { text: '🏆 Leaderboard',                                       callback_data: 'leaderboard'   },
    ],
    [
      { text: lang === 'en' ? '📊 Backtest'    : '📊 Backtest',     callback_data: 'backtest' },
      { text: lang === 'en' ? '🔔 My alerts'   : '🔔 Mes alertes',  callback_data: 'alerts'   },
    ],
    [
      { text: lang === 'en' ? '👥 Referral'    : '👥 Parrainage',   callback_data: 'referral' },
      { text: lang === 'en' ? '🌐 Language'    : '🌐 Langue',       callback_data: 'language' },
    ],
    [
      { text: lang === 'en' ? '💸 Withdraw'    : '💸 Retirer gains', callback_data: 'withdrawal_start' },
    ],
    [{ text: '🏠 Menu', callback_data: 'main_menu' }],
  ]);
}

// ─── Affiliation v7.0 ─────────────────────────────────────────────────────────
function getAffiliateKeyboard(lang = 'fr') {
  return kb([
    [{ text: lang === 'en' ? '🔗 My link'    : '🔗 Mon lien',      callback_data: 'affiliate_link'     }],
    [{ text: lang === 'en' ? '📊 My stats'   : '📊 Mes stats',     callback_data: 'affiliate_stats'    }],
    [{ text: lang === 'en' ? '💸 Withdraw'   : '💸 Retirer gains', callback_data: 'affiliate_withdraw' }],
    [{ text: '🏠 Menu', callback_data: 'main_menu' }],
  ]);
}

// ─── Tournoi v7.0 ────────────────────────────────────────────────────────────
function getTournamentKeyboard(lang = 'fr') {
  return kb([
    [{ text: lang === 'en' ? '🏆 Current ranking' : '🏆 Classement actuel', callback_data: 'tournament_current' }],
    [{ text: lang === 'en' ? '📜 History'          : '📜 Historique',        callback_data: 'tournament_history' }],
    [{ text: '🏠 Menu', callback_data: 'main_menu' }],
  ]);
}

// ─── Pool/Groupe v7.0 ─────────────────────────────────────────────────────────
function getPoolKeyboard(lang = 'fr') {
  return kb([
    [{ text: lang === 'en' ? '➕ Create group' : '➕ Créer un groupe', callback_data: 'pool_create' }],
    [{ text: lang === 'en' ? '🔗 Join group'   : '🔗 Rejoindre',      callback_data: 'pool_join'   }],
    [{ text: lang === 'en' ? '📊 My group'     : '📊 Mon groupe',     callback_data: 'pool_stats'  }],
    [{ text: '🏠 Menu', callback_data: 'main_menu' }],
  ]);
}

// ─── Copy-Trading v7.0 ────────────────────────────────────────────────────────
function getCopyTradingKeyboard(lang = 'fr') {
  return kb([
    [{ text: lang === 'en' ? '📋 Available traders' : '📋 Traders disponibles', callback_data: 'copy_list' }],
    [{ text: lang === 'en' ? '🌟 Become source'     : '🌟 Devenir source',      callback_data: 'copy_lead' }],
    [{ text: lang === 'en' ? '⏹ Stop copying'       : '⏹ Arrêter de copier',   callback_data: 'copy_stop' }],
    [{ text: '🏠 Menu', callback_data: 'main_menu' }],
  ]);
}

// ─── Fiat v7.0 ───────────────────────────────────────────────────────────────
function getFiatKeyboard(lang = 'fr') {
  return kb([
    [{ text: lang === 'en' ? '💸 Buy USDT'  : '💸 Acheter USDT', callback_data: 'fiat_buy'     }],
    [{ text: lang === 'en' ? '💶 Sell USDT' : '💶 Vendre USDT',  callback_data: 'fiat_sell'    }],
    [{ text: lang === 'en' ? '📜 History'   : '📜 Historique',   callback_data: 'fiat_history' }],
    [{ text: '🏠 Menu', callback_data: 'main_menu' }],
  ]);
}

// ─── Retrait v7.0 ────────────────────────────────────────────────────────────
function getWithdrawalKeyboard(lang = 'fr') {
  return kb([
    [{ text: lang === 'en' ? '💸 Initiate withdrawal' : '💸 Initier un retrait', callback_data: 'withdrawal_init'    }],
    [{ text: lang === 'en' ? '📜 History'              : '📜 Historique',         callback_data: 'withdrawal_history' }],
    [{ text: '🏠 Menu', callback_data: 'main_menu' }],
  ]);
}

// ─── Paramètres ───────────────────────────────────────────────────────────────
function getSettingsKeyboard(lang = 'fr', hasApi = false) {
  const binanceButton = hasApi
    ? { text: lang === 'en' ? '🔌 Disconnect Binance' : '🔌 Déconnecter Binance', callback_data: 'remove_api' }
    : { text: lang === 'en' ? '🔑 Connect Binance'    : '🔑 Connecter Binance',   callback_data: 'add_api'    };

  return kb([
    [binanceButton],
    [{ text: lang === 'en' ? '🛡️ Risk Manager'      : '🛡️ Risk Manager',       callback_data: 'risk_settings' }],
    [{ text: lang === 'en' ? '💡 Reduce commission' : '💡 Réduire commission', callback_data: 'subscription'  }],
    [{ text: lang === 'en' ? '🌐 Language'          : '🌐 Langue',             callback_data: 'language'      }],
    [
      { text: '💬 Telegram', url: ADMIN_URL    },
      { text: '📱 WhatsApp', url: WHATSAPP_URL },
    ],
    [{ text: '🏠 Menu', callback_data: 'main_menu' }],
  ]);
}

// ─── Trading ──────────────────────────────────────────────────────────────────
function getTradingKeyboard(lang = 'fr') {
  return kb([
    [
      { text: lang === 'en' ? '▶️ Start Trading' : '▶️ Activer Trading', callback_data: 'start_trading' },
      { text: lang === 'en' ? '⏹ Stop'           : '⏹ Stopper',          callback_data: 'stop_trading'  },
    ],
    [
      { text: '📉 DCA',      callback_data: 'strategy_dca'  },
      { text: '⚡ Grid Bot', callback_data: 'strategy_grid' },
    ],
    [{ text: lang === 'en' ? '📊 Status' : '📊 Statut', callback_data: 'trading_status' }],
    [{ text: '🏠 Menu', callback_data: 'main_menu' }],
  ]);
}

// ─── DCA ──────────────────────────────────────────────────────────────────────
function dcaActions(isActive, lang = 'fr') {
  return kb([
    [{ text: isActive
        ? (lang === 'en' ? '⏸ Disable DCA' : '⏸ Désactiver DCA')
        : (lang === 'en' ? '▶️ Enable DCA'  : '▶️ Activer DCA'),
       callback_data: isActive ? 'stop_trading' : 'start_trading' }],
    [{ text: lang === 'en' ? '⚙️ Settings' : '⚙️ Paramètres', callback_data: 'settings'      }],
    [{ text: lang === 'en' ? '◀️ Back'     : '◀️ Retour',      callback_data: 'start_trading' }],
  ]);
}

function connectBinancePrompt(lang = 'fr') {
  return kb([
    [{ text: lang === 'en' ? '🔑 Connect Binance' : '🔑 Connecter Binance', callback_data: 'add_api'       }],
    [{ text: lang === 'en' ? '◀️ Back'            : '◀️ Retour',            callback_data: 'start_trading' }],
  ]);
}

// ─── Exports ──────────────────────────────────────────────────────────────────
module.exports = {
  kb,
  mainKeyboard,
  mainMenu:              mainKeyboard,
  getMainKeyboard,
  getMainMenu,
  getBackKeyboard,
  getSubscriptionKeyboard,
  getSubPlansMenu,
  getStrategiesKeyboard,
  getSymbolKeyboard,
  getConfirmKeyboard,
  getDashboardKeyboard,
  getPortfolioKeyboard,
  getSignalsKeyboard,
  getOutilsKeyboard,
  getSettingsKeyboard,
  getTradingKeyboard,
  getAffiliateKeyboard,
  getTournamentKeyboard,
  getPoolKeyboard,
  getCopyTradingKeyboard,
  getFiatKeyboard,
  getWithdrawalKeyboard,
  dcaActions,
  connectBinancePrompt,
  backTo:      getBackKeyboard,
  confirm:     getConfirmKeyboard,
  ADMIN_URL,
  WHATSAPP_URL,
};