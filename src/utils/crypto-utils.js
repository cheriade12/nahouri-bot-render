'use strict';

/**
 * Chiffrement des clés exchange — AES-256-GCM (authentifié).
 * Format : v2:<iv>:<tag>:<données> (hex). Aucun repli en clair : sans ENCRYPTION_KEY valide, on refuse.
 */
const crypto = require('crypto');
const logger = require('./logger');

const ALGO = 'aes-256-gcm';
const VERSION = 'v2';
const AAD = Buffer.from('nahouri-bot:key:v2');

function getKey() {
  const raw = process.env.ENCRYPTION_KEY || '';
  if (!/^[0-9a-fA-F]{64}$/.test(raw)) {
    throw new Error('ENCRYPTION_KEY absente ou invalide (64 caractères hexadécimaux requis)');
  }
  return Buffer.from(raw, 'hex');
}

function isConfigured() {
  try { getKey(); return true; } catch (_) { return false; }
}

function encryptKey(text) {
  if (!text) return null;
  try {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv(ALGO, getKey(), iv);
    cipher.setAAD(AAD);
    const enc = Buffer.concat([cipher.update(String(text), 'utf8'), cipher.final()]);
    return `${VERSION}:${iv.toString('hex')}:${cipher.getAuthTag().toString('hex')}:${enc.toString('hex')}`;
  } catch (e) {
    logger.error(`[CRYPTO] chiffrement impossible : ${e.message}`);
    return null;
  }
}

function decryptKey(payload) {
  if (!payload || typeof payload !== 'string') return null;
  try {
    const [ver, ivHex, tagHex, dataHex] = payload.split(':');
    if (ver !== VERSION || !ivHex || !tagHex || !dataHex) throw new Error('format inconnu');
    const decipher = crypto.createDecipheriv(ALGO, getKey(), Buffer.from(ivHex, 'hex'));
    decipher.setAAD(AAD);
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    return Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]).toString('utf8');
  } catch (e) {
    logger.error(`[CRYPTO] déchiffrement refusé : ${e.message}`);
    return null;
  }
}

function generateKey() { return crypto.randomBytes(32).toString('hex'); }

module.exports = { encryptKey, decryptKey, isConfigured, generateKey, encrypt: encryptKey, decrypt: decryptKey };