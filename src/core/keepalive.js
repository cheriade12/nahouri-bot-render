// src/core/keepalive.js - Maintien en vie du bot
const http = require('http');
const https = require('https');
const { logger } = require('../utils/logger');

let interval = null;

/**
 * Effectue une requête HTTP/HTTPS pour garder le bot actif
 * @param {string} url - URL à pinger
 * @returns {Promise<boolean>} - Succès ou échec
 */
async function pingUrl(url) {
    return new Promise((resolve) => {
        const client = url.startsWith('https') ? https : http;
        
        const request = client.get(url, (response) => {
            // Consommer les données pour libérer la mémoire
            response.resume();
            
            if (response.statusCode >= 200 && response.statusCode < 300) {
                resolve(true);
            } else {
                resolve(false);
            }
        });
        
        request.on('error', (error) => {
            resolve(false);
        });
        
        // Timeout après 10 secondes
        request.setTimeout(10000, () => {
            request.destroy();
            resolve(false);
        });
    });
}

function startKeepAlive() {
    const url = process.env.NAHOURI_BOT_URL;
    if (!url) {
        logger.warn('⚠️ NAHOURI_BOT_URL non défini - keep-alive désactivé');
        return;
    }
    
    logger.info(`🏓 Keep-alive configuré pour: ${url}`);
    
    interval = setInterval(async () => {
        try {
            const success = await pingUrl(url);
            if (success) {
                logger.debug('🏓 Keep-alive ping réussi');
            } else {
                logger.warn(`⚠️ Keep-alive ping échec (status non 2xx)`);
            }
        } catch (error) {
            logger.error(`❌ Erreur keep-alive: ${error.message}`);
        }
    }, 600000); // 10 minutes
    
    logger.info('🏓 Keep-alive démarré (intervalle: 10 minutes)');
}

function stopKeepAlive() {
    if (interval) {
        clearInterval(interval);
        interval = null;
        logger.info('🏓 Keep-alive arrêté');
    }
}

/**
 * Fonction appelée par le scheduler pour un ping ponctuel
 */
async function pingBot() {
    const url = process.env.NAHOURI_BOT_URL;
    if (!url) {
        return false;
    }
    
    try {
        const success = await pingUrl(url);
        if (success) {
            logger.debug('🏓 Ping bot manuel réussi');
        }
        return success;
    } catch (error) {
        logger.error(`❌ Erreur ping bot: ${error.message}`);
        return false;
    }
}

module.exports = { startKeepAlive, stopKeepAlive, pingBot };