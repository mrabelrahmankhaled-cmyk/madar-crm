import 'dotenv/config'; // Must be first — loads .env before any other import

import http from 'node:http';
import process from 'node:process';

import express, { type Request } from 'express';
import cors from 'cors';

import { logger } from './logger.js';
import { createWebhookRouter } from './routes/webhook.js';
import { createSendRouter } from './routes/send.js';

const log = logger.child({ module: 'Server' });

// ─────────────────────────────────────────────────────────────────────────────
//  Configuration
// ─────────────────────────────────────────────────────────────────────────────
const PORT = Number(process.env.PORT ?? 3001);

// Optional internal API key for securing the endpoints.
// When set, all requests must include:  Authorization: Bearer <INTERNAL_API_KEY>
const INTERNAL_API_KEY = process.env.INTERNAL_API_KEY;

// ─────────────────────────────────────────────────────────────────────────────
//  Express App
// ─────────────────────────────────────────────────────────────────────────────
const app = express();

// ── Global Middleware ─────────────────────────────────────────────────────────

// CORS: allow the Next.js frontend origin (localhost:3000 in dev)
app.use(
  cors({
    origin: process.env.ALLOWED_ORIGIN ?? 'http://localhost:3000',
    methods: ['GET', 'POST'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Hub-Signature-256'],
  }),
);

// Parse JSON request bodies (max 1mb).
// We configure verify to populate req.rawBody, which is critical for Webhook signature verification!
app.use(
  express.json({
    limit: '1mb',
    verify: (req: Request & { rawBody?: Buffer }, res, buf) => {
      req.rawBody = buf;
    },
  })
);

// ── Request logger ────────────────────────────────────────────────────────────
app.use((req, res, next) => {
  log.debug({ method: req.method, path: req.path, query: req.query }, 'Incoming request');
  next();
});

// ── Optional API key authentication ──────────────────────────────────────────
if (INTERNAL_API_KEY) {
  app.use('/api', (req, res, next) => {
    // The webhook route must NOT be secured by INTERNAL_API_KEY because Meta calls it directly.
    if (req.path.startsWith('/webhook')) {
      return next();
    }
    // The send route authenticates the CRM agent with their Supabase session
    // token (see routes/send.ts), so it does not use INTERNAL_API_KEY.
    if (req.path.startsWith('/whatsapp/send')) {
      return next();
    }

    const authHeader = req.headers.authorization;
    const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;

    if (token !== INTERNAL_API_KEY) {
      log.warn({ path: req.path, ip: req.ip }, 'Unauthorized request — invalid API key');
      res.status(401).json({ error: 'Unauthorized: invalid or missing API key' });
      return;
    }
    next();
  });
} else {
  log.warn('INTERNAL_API_KEY is not set. API endpoints are unauthenticated. This is acceptable for local development but MUST be set in production.');
}

// ── Routes ────────────────────────────────────────────────────────────────────
app.use('/api/webhook', createWebhookRouter());
app.use('/api/whatsapp/send', createSendRouter());

// Healthcheck
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// ─────────────────────────────────────────────────────────────────────────────
//  Server Startup
// ─────────────────────────────────────────────────────────────────────────────
const server = http.createServer(app);

server.listen(PORT, '0.0.0.0', () => {
  log.info(`Starting WhatsApp Monitoring Service...`);
  log.info(`Server is running on http://0.0.0.0:${PORT}`);
  log.info(`Webhook Endpoint: http://0.0.0.0:${PORT}/api/webhook`);
});

// ── Graceful Shutdown ────────────────────────────────────────────────────────
let isShuttingDown = false;
const shutdown = (signal: string) => {
  if (isShuttingDown) return;
  isShuttingDown = true;
  log.info({ signal }, 'Received shutdown signal, closing server...');

  server.close(() => {
    log.info('HTTP server closed');
    process.exit(0);
  });

  setTimeout(() => {
    log.error('Could not close gracefully in time, forcefully shutting down');
    process.exit(1);
  }, 10000).unref();
};

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
