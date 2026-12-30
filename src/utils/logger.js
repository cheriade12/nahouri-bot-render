'use strict';

/**
 * src/utils/logger.js
 * Nahouri Bot v5.0 — Logger professionnel Winston
 *
 * AUDIT v5.0.1 — aucun bug critique, améliorations mineures :
 *  - [OPT-01] Logs fichiers désactivés sur Render (filesystem éphémère)
 *             → activés uniquement en développement local (NODE_ENV !== 'production')
 *  - [OPT-02] Détection propre via IS_RENDER || NODE_ENV
 *  - [OPT-03] Conservation de toute la logique existante (winston, colorize, splat)
 */

const winston = require('winston');
const path    = require('path');
const fs      = require('fs');

// ─── Environnement ────────────────────────────────────────────────────────────
// Sur Render, le filesystem est éphémère → les fichiers log disparaissent
// à chaque redeploy. On n'écrit sur disque qu'en développement local.
const IS_PRODUCTION = process.env.NODE_ENV === 'production' || !!process.env.RENDER;

// ─── Dossier logs (dev uniquement) ───────────────────────────────────────────
const logsDir = path.join(__dirname, '../../logs');
if (!IS_PRODUCTION) {
  try {
    if (!fs.existsSync(logsDir)) {
      fs.mkdirSync(logsDir, { recursive: true });
    }
  } catch (_) {
    // Ignorer — on utilisera la console seule
  }
}

// ─── Format ───────────────────────────────────────────────────────────────────
const logFormat = winston.format.combine(
  winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
  winston.format.errors({ stack: true }),
  winston.format.splat(),
  winston.format.printf(({ timestamp, level, message, stack }) => {
    if (stack) {
      return `${timestamp} [${level.toUpperCase()}]: ${message}\n${stack}`;
    }
    return `${timestamp} [${level.toUpperCase()}]: ${message}`;
  })
);

// ─── Transports ───────────────────────────────────────────────────────────────
const transports = [
  // Console toujours active (Render lit stdout/stderr nativement)
  new winston.transports.Console({
    format: winston.format.combine(
      winston.format.colorize(),
      logFormat
    ),
  }),
];

// Fichiers uniquement en développement local
if (!IS_PRODUCTION) {
  try {
    if (fs.existsSync(logsDir)) {
      transports.push(
        new winston.transports.File({
          filename : path.join(logsDir, 'error.log'),
          level    : 'error',
          maxsize  : 10485760, // 10 MB
          maxFiles : 5,
        }),
        new winston.transports.File({
          filename : path.join(logsDir, 'combined.log'),
          maxsize  : 10485760,
          maxFiles : 5,
        })
      );
    }
  } catch (_) {
    // Ignorer les erreurs filesystem
  }
}

// ─── Instance logger ──────────────────────────────────────────────────────────
const logger = winston.createLogger({
  level       : process.env.LOG_LEVEL || 'info',
  format      : logFormat,
  transports  : transports,
  exitOnError : false,
});

module.exports = logger;