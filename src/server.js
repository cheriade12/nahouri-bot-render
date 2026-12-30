'use strict';

const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const logger = require('./utils/logger');
const db = require('./storage/database');

let _bot = null;
const getBot = () => _bot;
function setBot(b) {
  _bot = b;
  const url = process.env.MINIAPP_URL;
  if (!url) return;
  b.telegram.callApi('setChatMenuButton', {
    menu_button: { type: 'web_app', text: '📈 Robot', web_app: { url: `${url.replace(/\/$/, '')}/app` } },
  }).catch((e) => logger.warn(`[App] bouton menu : ${e.message}`));
}

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(rateLimit({ windowMs: 60000, limit: 120, standardHeaders: true, legacyHeaders: false }));
  app.use(require('./robot/webapp'));
  app.use(helmet());

  app.get('/health', (req, res) => res.status(200).json({ status: 'ok' }));

  let lastCheck = 0; let lastOk = false;
  app.get('/ready', async (req, res) => {
    if (Date.now() - lastCheck > 10000) {
      lastOk = await db.connectDatabase().catch(() => false);
      lastCheck = Date.now();
    }
    const ok = lastOk && !!_bot;
    res.status(ok ? 200 : 503).json({ ready: ok, database: lastOk, bot: !!_bot });
  });

  app.all('/webhooks/*', (req, res) => res.status(503).json({ error: 'unavailable' }));
  app.use((req, res) => res.status(404).json({ error: 'not_found' }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    logger.error(`[HTTP] ${err.message}`);
    res.status(500).json({ error: 'internal' });
  });
  return app;
}

function startServer(port = process.env.PORT || 10000) {
  const server = createApp().listen(port, '0.0.0.0', () => {
    logger.info(`✅ Serveur HTTP prêt sur le port ${server.address().port}`);
  });
  return server;
}

module.exports = { createApp, startServer, setBot, getBot };