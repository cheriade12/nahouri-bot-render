// src/utils/i18n.js — Nahouri Bot v7.0

const translations = {
  fr: {
    // === COMMUN ===
    welcome: "🤖 *Bienvenue sur Nahouri Bot v7.0*\n\nVotre bot de trading crypto automatisé 24h/24\n\n🚀 Zéro abonnement obligatoire\n💰 Commission uniquement sur les gains\n📊 Trading sur Binance",
    language_set: "✅ Langue définie sur *Français*",
    error: "❌ Une erreur est survenue. Réessayez plus tard.",
    loading: "⏳ Chargement en cours...",
    cancel: "❌ Annuler",
    back: "🔙 Retour",
    confirm: "✅ Confirmer",

    // === PLANS ET TARIFS ===
    plans_title: "💰 *NOS TARIFS* 💰\n\n┌─────────────────────────────────────────────┐\n│ *PLANS D'ABONNEMENT*                         │\n├─────────────────────────────────────────────┤\n│ 🆓 Gratuit     → 0 FCFA/mois  (commission 7%)│\n│ ⭐ Standard    → 3 000 FCFA/mois (commission 4%)│\n│ 👑 VIP        → 7 000 FCFA/mois (commission 1%)│\n│ 🚀 Haute Gamme → 12 000 FCFA/mois (commission 0%)│\n└─────────────────────────────────────────────┘\n\n┌─────────────────────────────────────────────┐\n│ *SERVICES À LA CARTE*                        │\n├─────────────────────────────────────────────┤\n│ 💸 Frais de retrait          → 1 USDT       │\n│ 👨‍👩‍👧‍👦 Forfait Groupe        → 20 000 FCFA/mois│\n│ 📊 Copy-Trading              → 5 USDT/mois  │\n│ 🏢 Plan Entreprise           → 150 000 FCFA/mois│\n│ 🚨 Volatilité Premium        → 3 000 FCFA/mois│\n│ 🛡️ Protection Capital        → 5 000 FCFA/mois│\n│ 🔔 Signal Premium (unitaire) → 500 FCFA     │\n│ 🔔 Signal Premium (illimité) → 10 000 FCFA/mois│\n│ 🔑 Plan Pro API              → 25 000 FCFA/mois│\n└─────────────────────────────────────────────┘",

    // === AFFILIATION ===
    affiliate_title: "👥 *Programme d'Affiliation v7.0*\n\nParrainez vos amis et gagnez des commissions à vie !",
    affiliate_link: "🔗 *Votre lien unique* :\n`%link%`\n\nPartagez-le avec vos amis !",
    affiliate_stats: "📊 *Vos statistiques*\n\n👥 Niveau 1 : %level1% filleul(s)\n👥 Niveau 2 : %level2% petit(s)-filleul(s)\n💰 Gain total : %total% USDT\n⏳ En attente : %pending% USDT",
    affiliate_commission_level1: "🎉 *Commission Niveau 1*\n\nVotre filleul @%username% a généré %amount% USDT de commission.\n💸 Vous recevez : %reward% USDT (10%)",
    affiliate_commission_level2: "🎉 *Commission Niveau 2*\n\nLe filleul de votre filleul @%username% a généré %amount% USDT de commission.\n💸 Vous recevez : %reward% USDT (5%)",
    affiliate_min_payout: "⚠️ Montant minimum de retrait : 10 USDT. Vous avez actuellement %pending% USDT.",
    affiliate_withdraw_success: "✅ Retrait effectué ! %amount% USDT ont été envoyés à votre wallet.",
    affiliate_withdraw_error: "❌ Erreur lors du retrait. Réessayez plus tard.",

    // === TOURNOIS ===
    tournament_title: "🏆 *Tournoi Hebdomadaire*\n\nDu lundi au dimanche, le meilleur ROI% gagne !",
    tournament_rankings: "🏆 *Classement semaine %week%*\n\n🥇 1er : %first% USDT\n🥈 2e : %second% USDT\n🥉 3e : %third% USDT\n\n%rankings%",
    tournament_ranking_line: "%rank%. %name% → %roi%% ROI (%trades% trades)\n",
    tournament_your_rank: "\n📊 *Votre classement* : #%rank% (%roi%% ROI)\n💰 Prix potentiel : %prize% USDT",
    tournament_no_trades: "📭 Aucun trade cette semaine. Lancez le trading pour participer !",
    tournament_winner_notification: "🏆 *FÉLICITATIONS !*\n\nVous avez terminé %rank% du tournoi hebdomadaire !\n💰 Vous remportez %prize% USDT !\n\nLes gains ont été crédités sur votre compte.",

    // === FORFAIT GROUPE ===
    pool_title: "👨‍👩‍👧‍👦 *Forfait Famille/Groupe*\n\nTradez en équipe et réduisez vos commissions !",
    pool_create: "➕ *Créer un groupe*\n\nNom du groupe :\n(Prix : 20 000 FCFA/mois)",
    pool_created: "✅ Groupe *%name%* créé !\n\n📊 Commission du pool : 2%\n👥 Invitez des membres : /pool invite @username",
    pool_invite: "🔗 *Invitation*\n\n%inviter% vous invite à rejoindre *%pool%*\n\nCode : `%code%`\n/pool join %code%",
    pool_joined: "✅ Vous avez rejoint *%pool%* !\n\n📊 Commission pool : 2% (au lieu de %old%%)",
    pool_stats: "📊 *Statistiques du groupe %name%*\n\n💰 Capital total : %capital% USDT\n📈 PnL total : %pnl% USDT\n👥 Membres : %members%\n💸 Commission pool : 2%",

    // === COPY-TRADING ===
    copy_title: "📊 *Copy-Trading v7.0*\n\nCopiez les meilleurs traders automatiquement !",
    copy_lead: "🌟 *Devenir trader source*\n\nConditions :\n• Win rate > 60%\n• 50+ trades fermés\n• ROI mensuel > 15%\n\n💰 Vous gagnez 0.5% des gains des copieurs !",
    copy_lead_qualified: "✅ Félicitations ! Vous êtes maintenant trader source.\n\n🔗 Les utilisateurs peuvent vous copier avec /copy follow @%username%",
    copy_follow: "📎 *Copier @%username%*\n\n💰 Tarif : 5 USDT/mois\n📊 Performance : %winRate% win rate, %roi% ROI\n\nSouhaitez-vous copier ce trader ?",
    copy_started: "✅ Vous copiez maintenant *@%username%* !\n\nSes trades seront automatiquement répliqués sur votre compte.",
    copy_stopped: "❌ Vous ne copiez plus *@%username%*.",

    // === PROTECTION CAPITAL ===
    insurance_title: "🛡️ *Protection Capital*\n\nProtégez votre investissement contre les pertes !",
    insurance_subscribe: "📝 *Souscription*\n\nPrix : 5 000 FCFA/mois\n\n✅ Si perte >15% en un mois → remboursement (max 200 USDT)\n\nSouhaitez-vous activer cette option ?",
    insurance_active: "✅ Protection Capital activée !\n\n✅ Valable jusqu'au %date%\n🛡️ Montant garanti : 200 USDT max",
    insurance_refund: "🛡️ *Protection Capital déclenchée*\n\nVotre perte mensuelle : %loss%%\n💰 Remboursement : %refund% USDT crédités",

    // === ACHAT USDT AUTO ===
    fiat_title: "💰 *Achat USDT automatique*\n\nAchetez des USDT avec Orange/Moov/Wave instantanément !",
    fiat_buy: "💸 *Achat USDT*\n\nMontant en FCFA :\n(1 USDT ≈ 600 FCFA + frais 2-3%)",
    fiat_buy_confirm: "✅ Demande d'achat enregistrée !\n\n📱 Lien de paiement envoyé par WhatsApp.\n\n💰 %usdt% USDT seront crédités après confirmation.",
    fiat_buy_success: "✅ *Achat réussi !*\n\n💰 %usdt% USDT ont été crédités sur votre wallet Binance.\n📊 Transaction : %txid%",
    fiat_sell: "💶 *Vente USDT*\n\nMontant en USDT à vendre :\n(Vous recevrez FCFA sur Orange/Moov/Wave)",

    // === PLAN ENTREPRISE ===
    enterprise_title: "🏢 *Plan Entreprise*\n\nSolution complète pour SARL, PME et bureaux d'études.",
    enterprise_desc: "📋 *Forfait Entreprise*\n\n💰 Prix : 150 000 FCFA/mois\n\n✅ Audit mensuel des performances\n✅ Rapport PDF personnalisé\n✅ API complète\n✅ Support prioritaire téléphonique\n✅ Formation crypto trading\n✅ 5 comptes users inclus\n✅ Dashboard dédié\n\n📞 Contactez-nous : +226 74512280",

    // === PLAN PRO API ===
    pro_title: "🔑 *Plan Pro API*\n\nPour traders avancés et algorithmiques.",
    pro_desc: "📡 *Forfait Pro API*\n\n💰 Prix : 25 000 FCFA/mois\n\n✅ Clé API unique\n✅ Endpoints REST : positions, trades, PnL\n✅ Webhook notifications\n✅ Commission 0%\n✅ Rate limiting : 100 req/min",
    pro_apikey: "🔑 *Votre clé API*\n\nAPI Key : `%key%`\nAPI Secret : `%secret%`\n\n⚠️ Conservez ces informations précieusement !",

    // === RETRAIT ===
    withdrawal_fee_info: "💸 *Frais de retrait* : 1 USDT fixe\n\nMontant minimum : 2 USDT",
    withdrawal_confirm: "💰 *Demande de retrait*\n\nMontant : %amount% USDT\nCommission : %commission% USDT\nFrais fixes : 1 USDT\nNet reçu : %net% USDT\n\nConfirmez-vous ?",

    // === DASHBOARD ===
    dashboard_title: "📊 *Votre Dashboard*",
    dashboard_no_api: "⚠️ Connectez d'abord vos clés API Binance via *Paramètres*.",
    dashboard_capital: "💰 Capital investi : *%capital% USDT*",
    dashboard_pnl: "📈 PnL du mois : *%pnl% USDT*",
    dashboard_trades: "🤖 Trades actifs : *%trades%*",
    dashboard_commission: "💸 Commissions payées : *%commission% USDT*",
    dashboard_plan: "🏷️ Plan actuel : *%plan%*",
    dashboard_winrate: "🎯 Win rate : *%winrate%%*",

    // === TRADING ===
    trading_started: "✅ Trading démarré !\n\n📊 Stratégie : *%strategy%*\n💰 Montant : *%amount% USDT*\n🔄 Paire : *%symbol%*",
    trading_stopped: "⏹ Trading arrêté.",
    trading_no_api: "❌ Connectez d'abord vos clés API Binance.",
    trading_already_active: "⚠️ Le trading est déjà actif. Arrêtez d'abord le bot en cours.",

    // === PARRAINAGE ===
    referral_title: "👥 *Programme de Parrainage*\n\n🔗 Votre lien :\n`%link%`\n\n👥 Filleuls actifs : *%count%*\n🎁 Récompense : 1 mois Standard après 3 filleuls actifs",

    // === MISC ===
    cmd_not_found: "❌ Commande inconnue. Tapez /start pour voir le menu.",
    kill_switch_activated: "🛑 Kill switch activé. Tous vos trades sont arrêtés.",
    kill_switch_deactivated: "✅ Kill switch désactivé. Trading repris.",
    settings_title: "⚙️ *Paramètres*\n\nGérez vos clés API et préférences.",
    language_choose: "🌐 *Choisissez votre langue*",
    binance_connected: "✅ Binance connecté avec succès !",
    binance_error: "❌ Clés API invalides. Vérifiez et réessayez.",

    // === PROMO v7.0 ===
    promo_banner: "🎉 *PROMO LANCEMENT* 🎉\n\nAccès *Haute Gamme GRATUIT* pendant %hours%h !\n\nToutes les stratégies débloquées : Scalping IA, Swing, Copy Trading.\nLe bot trade pour de vrai avec des données 100% réelles — tu vois la performance exacte que tu aurais avec ton argent.\n\n⏰ Fin de la promo : %endtime%",
    promo_ended: "⏰ *La période promo est terminée !*\n\nTu as pu voir la performance réelle du bot. Maintenant choisis ton plan pour connecter tes fonds et trader pour de vrai !",
    promo_active_short: "🎉 PROMO : Accès Haute Gamme — %hours%h restantes",
  },

  en: {
    // === COMMON ===
    welcome: "🤖 *Welcome to Nahouri Bot v7.0*\n\nYour 24/7 automated crypto trading bot\n\n🚀 No mandatory subscription\n💰 Commission only on profits\n📊 Binance trading",
    language_set: "✅ Language set to *English*",
    error: "❌ An error occurred. Please try again later.",
    loading: "⏳ Loading...",
    cancel: "❌ Cancel",
    back: "🔙 Back",
    confirm: "✅ Confirm",

    // === PLANS & PRICING ===
    plans_title: "💰 *OUR PRICES* 💰\n\n┌─────────────────────────────────────────────┐\n│ *SUBSCRIPTION PLANS*                         │\n├─────────────────────────────────────────────┤\n│ 🆓 Free        → 0 FCFA/month  (7% fee)    │\n│ ⭐ Standard    → 3,000 FCFA/month (4% fee) │\n│ 👑 VIP        → 7,000 FCFA/month (1% fee) │\n│ 🚀 High End    → 12,000 FCFA/month (0% fee)│\n└─────────────────────────────────────────────┘\n\n┌─────────────────────────────────────────────┐\n│ *ADD-ON SERVICES*                            │\n├─────────────────────────────────────────────┤\n│ 💸 Withdrawal fee              → 1 USDT     │\n│ 👨‍👩‍👧‍👦 Group Plan            → 20,000 FCFA/month│\n│ 📊 Copy-Trading              → 5 USDT/month │\n│ 🏢 Enterprise Plan           → 150,000 FCFA/month│\n│ 🚨 Volatility Premium        → 3,000 FCFA/month│\n│ 🛡️ Capital Protection        → 5,000 FCFA/month│\n│ 🔔 Premium Signal (unit)     → 500 FCFA    │\n│ 🔔 Premium Signal (unlimited)→ 10,000 FCFA/month│\n│ 🔑 Pro API Plan              → 25,000 FCFA/month│\n└─────────────────────────────────────────────┘",

    // === AFFILIATE ===
    affiliate_title: "👥 *Affiliate Program v7.0*\n\nRefer your friends and earn lifetime commissions!",
    affiliate_link: "🔗 *Your unique link* :\n`%link%`\n\nShare it with your friends!",
    affiliate_stats: "📊 *Your stats*\n\n👥 Level 1 : %level1% referral(s)\n👥 Level 2 : %level2% sub-referral(s)\n💰 Total earned : %total% USDT\n⏳ Pending : %pending% USDT",
    affiliate_commission_level1: "🎉 *Level 1 Commission*\n\nYour referral @%username% generated %amount% USDT in fees.\n💸 You receive : %reward% USDT (10%)",
    affiliate_commission_level2: "🎉 *Level 2 Commission*\n\nYour sub-referral @%username% generated %amount% USDT in fees.\n💸 You receive : %reward% USDT (5%)",
    affiliate_min_payout: "⚠️ Minimum withdrawal amount : 10 USDT. You currently have %pending% USDT.",
    affiliate_withdraw_success: "✅ Withdrawal successful! %amount% USDT sent to your wallet.",
    affiliate_withdraw_error: "❌ Withdrawal error. Please try again later.",

    // === TOURNAMENT ===
    tournament_title: "🏆 *Weekly Tournament*\n\nMonday to Sunday, best ROI% wins!",
    tournament_rankings: "🏆 *Week %week% Rankings*\n\n🥇 1st : %first% USDT\n🥈 2nd : %second% USDT\n🥉 3rd : %third% USDT\n\n%rankings%",
    tournament_ranking_line: "%rank%. %name% → %roi%% ROI (%trades% trades)\n",
    tournament_your_rank: "\n📊 *Your rank* : #%rank% (%roi%% ROI)\n💰 Potential prize : %prize% USDT",
    tournament_no_trades: "📭 No trades this week. Start trading to participate!",
    tournament_winner_notification: "🏆 *CONGRATULATIONS!*\n\nYou finished %rank% in the weekly tournament!\n💰 You won %prize% USDT!\n\nFunds have been credited to your account.",

    // === GROUP POOL ===
    pool_title: "👨‍👩‍👧‍👦 *Family/Group Plan*\n\nTrade as a team and reduce your fees!",
    pool_create: "➕ *Create a group*\n\nGroup name :\n(Price : 20,000 FCFA/month)",
    pool_created: "✅ Group *%name%* created!\n\n📊 Pool fee : 2%\n👥 Invite members : /pool invite @username",
    pool_invite: "🔗 *Invitation*\n\n%inviter% invites you to join *%pool%*\n\nCode : `%code%`\n/pool join %code%",
    pool_joined: "✅ You joined *%pool%*!\n\n📊 Pool fee : 2% (instead of %old%%)",
    pool_stats: "📊 *Group %name% Stats*\n\n💰 Total capital : %capital% USDT\n📈 Total PnL : %pnl% USDT\n👥 Members : %members%\n💸 Pool fee : 2%",

    // === COPY-TRADING ===
    copy_title: "📊 *Copy-Trading v7.0*\n\nCopy top traders automatically!",
    copy_lead: "🌟 *Become a source trader*\n\nRequirements :\n• Win rate > 60%\n• 50+ closed trades\n• Monthly ROI > 15%\n\n💰 You earn 0.5% of your copiers' profits!",
    copy_lead_qualified: "✅ Congratulations! You are now a source trader.\n\n🔗 Users can copy you with /copy follow @%username%",
    copy_follow: "📎 *Copy @%username%*\n\n💰 Price : 5 USDT/month\n📊 Performance : %winRate% win rate, %roi% ROI\n\nDo you want to copy this trader?",
    copy_started: "✅ You are now copying *@%username%*!\n\nTheir trades will be automatically replicated to your account.",
    copy_stopped: "❌ You are no longer copying *@%username%*.",

    // === CAPITAL PROTECTION ===
    insurance_title: "🛡️ *Capital Protection*\n\nProtect your investment against losses!",
    insurance_subscribe: "📝 *Subscribe*\n\nPrice : 5,000 FCFA/month\n\n✅ If loss >15% in a month → refund (max 200 USDT)\n\nDo you want to activate this option?",
    insurance_active: "✅ Capital Protection activated!\n\n✅ Valid until %date%\n🛡️ Guaranteed amount : 200 USDT max",
    insurance_refund: "🛡️ *Capital Protection triggered*\n\nYour monthly loss : %loss%%\n💰 Refund : %refund% USDT credited",

    // === FIAT TO USDT ===
    fiat_title: "💰 *Automatic USDT Purchase*\n\nBuy USDT with Orange/Moov/Wave instantly!",
    fiat_buy: "💸 *Buy USDT*\n\nAmount in FCFA :\n(1 USDT ≈ 600 FCFA + 2-3% fees)",
    fiat_buy_confirm: "✅ Purchase request registered!\n\n📱 Payment link sent via WhatsApp.\n\n💰 %usdt% USDT will be credited after confirmation.",
    fiat_buy_success: "✅ *Purchase successful!*\n\n💰 %usdt% USDT credited to your Binance wallet.\n📊 Transaction : %txid%",
    fiat_sell: "💶 *Sell USDT*\n\nUSDT amount to sell :\n(You will receive FCFA on Orange/Moov/Wave)",

    // === ENTERPRISE PLAN ===
    enterprise_title: "🏢 *Enterprise Plan*\n\nComplete solution for SARL, SMEs and firms.",
    enterprise_desc: "📋 *Enterprise Plan*\n\n💰 Price : 150,000 FCFA/month\n\n✅ Monthly performance audit\n✅ Custom PDF report\n✅ Complete API\n✅ Priority phone support\n✅ Crypto trading training\n✅ 5 user accounts included\n✅ Dedicated dashboard\n\n📞 Contact us : +226 74512280",

    // === PRO API PLAN ===
    pro_title: "🔑 *Pro API Plan*\n\nFor advanced and algorithmic traders.",
    pro_desc: "📡 *Pro API Plan*\n\n💰 Price : 25,000 FCFA/month\n\n✅ Unique API key\n✅ REST endpoints : positions, trades, PnL\n✅ Webhook notifications\n✅ 0% commission\n✅ Rate limiting : 100 req/min",
    pro_apikey: "🔑 *Your API Key*\n\nAPI Key : `%key%`\nAPI Secret : `%secret%`\n\n⚠️ Keep this information safe!",

    // === WITHDRAWAL ===
    withdrawal_fee_info: "💸 *Withdrawal fee* : 1 USDT fixed\n\nMinimum amount : 2 USDT",
    withdrawal_confirm: "💰 *Withdrawal request*\n\nAmount : %amount% USDT\nCommission : %commission% USDT\nFixed fee : 1 USDT\nNet received : %net% USDT\n\nConfirm?",

    // === DASHBOARD ===
    dashboard_title: "📊 *Your Dashboard*",
    dashboard_no_api: "⚠️ Please connect your Binance API keys in *Settings* first.",
    dashboard_capital: "💰 Invested capital : *%capital% USDT*",
    dashboard_pnl: "📈 Monthly PnL : *%pnl% USDT*",
    dashboard_trades: "🤖 Active trades : *%trades%*",
    dashboard_commission: "💸 Commission paid : *%commission% USDT*",
    dashboard_plan: "🏷️ Current plan : *%plan%*",
    dashboard_winrate: "🎯 Win rate : *%winrate%%*",

    // === TRADING ===
    trading_started: "✅ Trading started!\n\n📊 Strategy : *%strategy%*\n💰 Amount : *%amount% USDT*\n🔄 Pair : *%symbol%*",
    trading_stopped: "⏹ Trading stopped.",
    trading_no_api: "❌ Please connect your Binance API keys first.",
    trading_already_active: "⚠️ Trading is already active. Stop the current bot first.",

    // === REFERRAL ===
    referral_title: "👥 *Referral Program*\n\n🔗 Your link :\n`%link%`\n\n👥 Active referrals : *%count%*\n🎁 Reward : 1 month Standard after 3 active referrals",

    // === MISC ===
    cmd_not_found: "❌ Unknown command. Type /start to see the menu.",
    kill_switch_activated: "🛑 Kill switch activated. All your trades are stopped.",
    kill_switch_deactivated: "✅ Kill switch deactivated. Trading resumed.",
    settings_title: "⚙️ *Settings*\n\nManage your API keys and preferences.",
    language_choose: "🌐 *Choose your language*",
    binance_connected: "✅ Binance connected successfully!",
    binance_error: "❌ Invalid API keys. Please check and try again.",

    // === PROMO v7.0 ===
    promo_banner: "🎉 *LAUNCH PROMO* 🎉\n\n*Free High End access* for %hours%h!\n\nAll strategies unlocked: Scalping AI, Swing, Copy Trading.\nThe bot trades for real with 100% real data — you see the exact performance you'd get with your money.\n\n⏰ Promo ends : %endtime%",
    promo_ended: "⏰ *The promo period has ended!*\n\nYou saw the bot's real performance. Now choose your plan to connect your funds and trade for real!",
    promo_active_short: "🎉 PROMO: High End access — %hours%h left",
  },
};

function t(key, lang = 'fr', vars = {}) {
  let text = translations[lang]?.[key] || translations['fr'][key] || key;
  for (const [k, v] of Object.entries(vars)) {
    text = text.replace(new RegExp(`%${k}%`, 'g'), v);
  }
  return text;
}

function getUserLang(user) {
  return user?.language === 'en' ? 'en' : 'fr';
}

module.exports = { t, getUserLang };