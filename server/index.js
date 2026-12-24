import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import cors from 'cors';
import express from 'express';
import { config, getActiveAiProviderName } from './config.js';
import { closeDb, getDbMode, initDb } from './db/index.js';
import { seedDatabase } from './db/seed.js';
import { closePubSub, getPubSubMode, initPubSub } from './realtime/pubsub.js';
import { createWsHub } from './realtime/wsHub.js';
import { getMatchSnapshot, startSimulatorLoop, stopSimulatorLoop } from './cricket/simulator.js';
import { initWebPush } from './push/webPush.js';
import authRoutes from './routes/auth.js';
import matchesRoutes from './routes/matches.js';
import predictionsRoutes from './routes/predictions.js';
import chatRoutes from './routes/chat.js';
import askRoutes from './routes/ask.js';
import pushRoutes from './routes/push.js';

export async function createServerApp({ startSim = config.autoSimulate } = {}) {
  await initDb();
  await seedDatabase();
  await initPubSub();
  initWebPush();

  const app = express();
  app.set('trust proxy', 1);

  app.use(
    cors({
      origin: config.corsOrigin === '*' ? true : config.corsOrigin.split(',').map((s) => s.trim()),
      credentials: false,
    }),
  );
  app.use(express.json({ limit: '256kb' }));

  // Basic security headers (keeps WS, PWA SW, and fonts working cleanly)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Instance-Id', config.instanceId);
    next();
  });

  const server = http.createServer(app);
  const wsHub = createWsHub({ server, getInitialSnapshot: getMatchSnapshot });

  // Required contract: GET /api/health -> { "status": "ok" }
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      instanceId: config.instanceId,
      db: getDbMode(),
      pubsub: getPubSubMode(),
      aiProvider: getActiveAiProviderName(),
      uptimeSeconds: Math.round(process.uptime()),
      ws: wsHub.getStats(),
    });
  });

  // REST API routes
  app.use('/api/auth', authRoutes);
  app.use('/api/matches', matchesRoutes);
  app.use('/api/matches', predictionsRoutes);
  app.use('/api/matches', chatRoutes);
  app.use('/api/matches', askRoutes);
  app.use('/api/push', pushRoutes);

  // Unknown API route handler
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Serve built React PWA from ../dist in production
  const distDir = path.resolve(
    path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')),
    '..',
    'dist',
  );
  if (fs.existsSync(distDir)) {
    app.use(
      express.static(distDir, {
        setHeaders(res, filePath) {
          if (filePath.endsWith('sw.js')) {
            res.setHeader('Cache-Control', 'no-cache');
            res.setHeader('Service-Worker-Allowed', '/');
          }
        },
      }),
    );
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/ws')) return next();
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    app.get('/', (_req, res) => {
      res.json({
        name: 'Krikbuzz Live API',
        status: 'ok',
        ws: '/ws?matchId=demo&since=0',
        health: '/api/health',
        note: 'Frontend not built yet. Run "npm run build" to serve the PWA.',
      });
    });
  }

  // Global error handler (malformed JSON, unexpected errors)
  app.use((err, _req, res, _next) => {
    if (err?.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Invalid JSON request body.' });
    }
    console.error('[server:error]', err);
    return res.status(500).json({ error: 'Internal server error.' });
  });

  if (startSim) {
    startSimulatorLoop();
  }

  return { app, server, wsHub };
}

// Boot directly when executed as main module
const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));

if (isMain) {
  createServerApp()
    .then(({ server, wsHub }) => {
      server.listen(config.port, '0.0.0.0', () => {
        console.log(
          `[krikbuzz] Server listening on http://localhost:${config.port} (instance=${config.instanceId}, db=${getDbMode()}, pubsub=${getPubSubMode()}, ai=${getActiveAiProviderName()})`,
        );
      });

      const shutdown = async (signal) => {
        console.log(`[krikbuzz] Received ${signal}, shutting down gracefully...`);
        stopSimulatorLoop();
        wsHub.close();
        server.close(async () => {
          await closePubSub();
          await closeDb();
          process.exit(0);
        });
        setTimeout(() => process.exit(0), 5000).unref();
      };
      process.on('SIGINT', () => shutdown('SIGINT'));
      process.on('SIGTERM', () => shutdown('SIGTERM'));
    })
    .catch((err) => {
      console.error('[krikbuzz] Fatal startup error:', err);
      process.exit(1);
    });
}
