// ============================================================
// src/analysis/market-ai.js — Nahouri Bot v5.0
// Analyse narrative macro marché via DeepSeek IA
// CommonJS UNIQUEMENT
// ============================================================

'use strict';

const axios   = require('axios');
const logger  = require('../utils/logger');
const config  = require('../config');

// ─── Configuration ─────────────────────────────────────────────────────────
const MARKET_AI_CONFIG = {
  cacheDuration:  30 * 60 * 1000, // 30 minutes cache
  maxTokens:      800,
  timeout:        10000,
  deepseekUrl:    'https://api.deepseek.com/v1/chat/completions',
  deepseekModel:  'deepseek-chat',
};

// ─── Cache interne ─────────────────────────────────────────────────────────
let cache = {
  lastAnalysis: null,
  lastUpdate:   0,
};

// ─── Analyse macro complète via DeepSeek ──────────────────────────────────
async function getMacroAnalysis(marketData, sentimentData) {
  const deepseekKey = config.env.DEEPSEEK_API_KEY;

  if (!deepseekKey) {
    logger.warn('[MarketAI] DEEPSEEK_API_KEY absent — analyse IA indisponible');
    return getFallbackAnalysis(marketData, sentimentData);
  }

  // Utiliser le cache si récent
  const now = Date.now();
  if (cache.lastAnalysis && (now - cache.lastUpdate) < MARKET_AI_CONFIG.cacheDuration) {
    logger.debug('[MarketAI] Analyse depuis cache');
    return cache.lastAnalysis;
  }

  try {
    const contextData = buildContextData(marketData, sentimentData);

    const prompt = [
      'Tu es un analyste crypto expert. Analyse le marché crypto actuel et donne une vision macro.',
      '',
      `Données de marché :`,
      `- Fear & Greed Index : ${contextData.fearGreed}/100 (${contextData.fearGreedLabel})`,
      `- Capitalisation totale : $${contextData.totalMarketCap}`,
      `- Volume 24h : $${contextData.volume24h}`,
      `- BTC Dominance : ${contextData.btcDominance}%`,
      `- Performance marché 24h : ${contextData.marketChange24h}%`,
      `- BTC : $${contextData.btcPrice} (${contextData.btcChange24h}%)`,
      `- ETH : $${contextData.ethPrice} (${contextData.ethChange24h}%)`,
      '',
      'Réponds UNIQUEMENT en JSON strict sans markdown :',
      '{',
      '  "tendance": "HAUSSIERE|BAISSIERE|NEUTRE",',
      '  "force": "FORTE|MODEREE|FAIBLE",',
      '  "horizon_court": "analyse 24-48h en français (2 phrases max)",',
      '  "horizon_moyen": "analyse 1-2 semaines en français (2 phrases max)",',
      '  "risques": "principaux risques en français (1 phrase)",',
      '  "opportunites": "meilleures opportunités en français (1 phrase)",',
      '  "conseil": "conseil trading concret en français (1 phrase)",',
      '  "score_bullish": 0-100',
      '}',
    ].join('\n');

    const response = await axios.post(
      MARKET_AI_CONFIG.deepseekUrl,
      {
        model:      MARKET_AI_CONFIG.deepseekModel,
        max_tokens: MARKET_AI_CONFIG.maxTokens,
        messages:   [{ role: 'user', content: prompt }],
      },
      {
        headers: {
          'Authorization': `Bearer ${deepseekKey}`,
          'Content-Type':  'application/json',
        },
        timeout: MARKET_AI_CONFIG.timeout,
      }
    );

    const raw  = response.data.choices[0].message.content.trim();
    const json = JSON.parse(raw.replace(/```json|```/g, '').trim());

    const analysis = {
      tendance:       json.tendance       || 'NEUTRE',
      force:          json.force          || 'FAIBLE',
      horizonCourt:   json.horizon_court  || 'Données insuffisantes.',
      horizonMoyen:   json.horizon_moyen  || 'Données insuffisantes.',
      risques:        json.risques        || 'Volatilité élevée.',
      opportunites:   json.opportunites   || 'Aucune opportunité claire.',
      conseil:        json.conseil        || 'Attendre une confirmation.',
      scoreBullish:   parseInt(json.score_bullish) || 50,
      source:         'DeepSeek IA',
      timestamp:      Date.now(),
    };

    // Mettre en cache
    cache.lastAnalysis = analysis;
    cache.lastUpdate   = now;

    logger.info(`[MarketAI] ✅ Analyse macro : ${analysis.tendance} (${analysis.force}) — bullish=${analysis.scoreBullish}%`);
    return analysis;

  } catch (err) {
    logger.error(`[MarketAI] getMacroAnalysis error: ${err.message}`);
    return getFallbackAnalysis(marketData, sentimentData);
  }
}

// ─── Analyse d'une crypto spécifique ──────────────────────────────────────
async function getCryptoAnalysis(symbol, indicators) {
  const deepseekKey = config.env.DEEPSEEK_API_KEY;

  if (!deepseekKey) {
    return { signal: 'NEUTRE', confidence: 0, reason: 'DeepSeek non configuré' };
  }

  try {
    const prompt = [
      `Analyse technique rapide pour ${symbol} en vue d'un trade.`,
      '',
      `Indicateurs actuels :`,
      `- Prix : ${indicators.price}`,
      `- RSI(14) : ${indicators.rsi || 'N/A'}`,
      `- EMA rapide : ${indicators.emaFast || 'N/A'}`,
      `- EMA lente : ${indicators.emaSlow || 'N/A'}`,
      `- Tendance 4H : ${indicators.trend4h || 'N/A'}`,
      `- Tendance 1D : ${indicators.trend1d || 'N/A'}`,
      `- Volume : ${indicators.volume || 'N/A'} USDT`,
      '',
      'Réponds UNIQUEMENT en JSON strict sans markdown :',
      '{"signal":"ACHETER|VENDRE|ATTENDRE","confidence":0-100,"reason":"raison courte en français"}',
    ].join('\n');

    const response = await axios.post(
      MARKET_AI_CONFIG.deepseekUrl,
      {
        model:      MARKET_AI_CONFIG.deepseekModel,
        max_tokens: 150,
        messages:   [{ role: 'user', content: prompt }],
      },
      {
        headers: {
          'Authorization': `Bearer ${deepseekKey}`,
          'Content-Type':  'application/json',
        },
        timeout: 6000,
      }
    );

    const raw  = response.data.choices[0].message.content.trim();
    const json = JSON.parse(raw.replace(/```json|```/g, '').trim());

    logger.info(`[MarketAI] ${symbol}: ${json.signal} (${json.confidence}%) — ${json.reason}`);

    return {
      signal:     json.signal     || 'ATTENDRE',
      confidence: parseInt(json.confidence) || 0,
      reason:     json.reason     || 'Analyse indisponible',
      timestamp:  Date.now(),
    };
  } catch (err) {
    logger.error(`[MarketAI] getCryptoAnalysis(${symbol}): ${err.message}`);
    return { signal: 'ATTENDRE', confidence: 0, reason: err.message };
  }
}

// ─── Résumé marché pour Telegram ──────────────────────────────────────────
async function getMarketSummary(marketData, sentimentData) {
  const analysis = await getMacroAnalysis(marketData, sentimentData);
  if (!analysis) return '⚠️ Analyse IA temporairement indisponible.';

  const tendanceEmoji = analysis.tendance === 'HAUSSIERE' ? '🟢'
                      : analysis.tendance === 'BAISSIERE' ? '🔴'
                      : '⚪';

  const lines = [
    `🤖 *Analyse IA DeepSeek — Marché Crypto*`,
    ``,
    `${tendanceEmoji} *Tendance : ${analysis.tendance}* (${analysis.force})`,
    `📊 Score Haussier : *${analysis.scoreBullish}%*`,
    ``,
    `⏱ *Court terme (24-48h) :*`,
    `${analysis.horizonCourt}`,
    ``,
    `📅 *Moyen terme (1-2 sem) :*`,
    `${analysis.horizonMoyen}`,
    ``,
    `⚠️ *Risques :* ${analysis.risques}`,
    `💡 *Opportunités :* ${analysis.opportunites}`,
    ``,
    `✅ *Conseil :* ${analysis.conseil}`,
    ``,
    `_Source : ${analysis.source} • ${new Date(analysis.timestamp).toLocaleTimeString('fr-FR')}_`,
  ];

  return lines.join('\n');
}

// ─── Construction données contexte ────────────────────────────────────────
function buildContextData(marketData, sentimentData) {
  const fg    = sentimentData?.fearGreed || {};
  const mkt   = sentimentData?.market   || marketData || {};
  const coins  = mkt.coins || [];
  const btc    = coins.find(c => c.symbol === 'BTC') || {};
  const eth    = coins.find(c => c.symbol === 'ETH') || {};

  return {
    fearGreed:       fg.value         || 50,
    fearGreedLabel:  fg.label         || 'Neutre',
    totalMarketCap:  mkt.totalMarketCap
      ? `${(mkt.totalMarketCap / 1e12).toFixed(2)}T`
      : 'N/A',
    volume24h:       mkt.totalVolume24h
      ? `${(mkt.totalVolume24h / 1e9).toFixed(1)}B`
      : 'N/A',
    btcDominance:    mkt.btcDominance
      ? mkt.btcDominance.toFixed(1)
      : 'N/A',
    marketChange24h: mkt.marketCapChangePercent
      ? mkt.marketCapChangePercent.toFixed(2)
      : '0',
    btcPrice:        btc.price     ? btc.price.toLocaleString()   : 'N/A',
    btcChange24h:    btc.change24h ? btc.change24h.toFixed(2)     : '0',
    ethPrice:        eth.price     ? eth.price.toLocaleString()   : 'N/A',
    ethChange24h:    eth.change24h ? eth.change24h.toFixed(2)     : '0',
  };
}

// ─── Analyse de repli (sans DeepSeek) ─────────────────────────────────────
function getFallbackAnalysis(marketData, sentimentData) {
  const fg    = sentimentData?.fearGreed || {};
  const score = fg.value || 50;

  const tendance = score < 40 ? 'HAUSSIERE'
                 : score > 65 ? 'BAISSIERE'
                 : 'NEUTRE';

  return {
    tendance,
    force:          'FAIBLE',
    horizonCourt:   'Analyse IA indisponible. Basé sur Fear & Greed uniquement.',
    horizonMoyen:   'Configurer DEEPSEEK_API_KEY pour une analyse complète.',
    risques:        'Volatilité crypto standard.',
    opportunites:   score < 30 ? 'Zone de peur extrême — opportunité potentielle.' : 'Aucune opportunité claire.',
    conseil:        'Attendre confirmation avant d\'entrer en position.',
    scoreBullish:   100 - score,
    source:         'Analyse locale (DeepSeek absent)',
    timestamp:      Date.now(),
  };
}

// ─── Invalider le cache ────────────────────────────────────────────────────
function invalidateCache() {
  cache = { lastAnalysis: null, lastUpdate: 0 };
  logger.info('[MarketAI] Cache invalidé');
}

module.exports = {
  getMacroAnalysis,
  getCryptoAnalysis,
  getMarketSummary,
  invalidateCache,
  MARKET_AI_CONFIG,
};