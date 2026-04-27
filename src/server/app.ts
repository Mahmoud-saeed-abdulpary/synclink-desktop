import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import path from 'path';
import { createServer } from 'http';
import { pairingRouter } from './routes/pairing.routes';
import { transferRouter } from './routes/transfer.routes';
import { filesRouter } from './routes/files.routes';
import { sessionRouter } from './routes/session.routes';
import { wsServer } from './websocket/ws-server';
import type { AppSettings } from '../shared/types';

export function createApp(settings: AppSettings) {
  const app = express();
  const httpServer = createServer(app);

  // ── Security ───────────────────────────────────────────
  app.use(
    helmet({
      contentSecurityPolicy: false, // Disabled for local network use
      crossOriginEmbedderPolicy: false,
    }),
  );

  // Only allow local network origins
  app.use(
    cors({
      origin: (origin, callback) => {
        // Allow requests with no origin (mobile apps, curl) or local IPs
        if (!origin) return callback(null, true);
        const isLocal =
          origin.includes('localhost') ||
          origin.includes('127.0.0.1') ||
          /^https?:\/\/192\.168\.\d+\.\d+/.test(origin) ||
          /^https?:\/\/10\.\d+\.\d+\.\d+/.test(origin) ||
          /^https?:\/\/172\.(1[6-9]|2\d|3[01])\.\d+\.\d+/.test(origin);
        callback(null, isLocal);
      },
      credentials: true,
    }),
  );

  // Rate limiting — prevent abuse even on local network
  const apiLimiter = rateLimit({
    windowMs: 60_000,
    max: 500,
    standardHeaders: true,
    legacyHeaders: false,
  });

  const pairingLimiter = rateLimit({
    windowMs: 60_000,
    max: 10,
    message: { success: false, error: 'Too many pairing attempts' },
  });

  // ── Body parsing ───────────────────────────────────────
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));

  // ── Static: Mobile browser UI ──────────────────────────
  const mobileUiPath = path.join(__dirname, '..', 'mobile-ui');
  app.use('/mobile', express.static(mobileUiPath));
  app.use('/mobile/*', (_req, res) => {
    res.sendFile(path.join(mobileUiPath, 'index.html'));
  });

  // ── Connect page (QR landing) ──────────────────────────
  app.get('/connect', (_req, res) => {
    res.sendFile(path.join(mobileUiPath, 'index.html'));
  });

  // ── API routes ─────────────────────────────────────────
  app.use('/api', apiLimiter);
  app.use('/api/pairing', pairingLimiter, pairingRouter);
  app.use('/api/transfers', transferRouter);
  app.use('/api/files', filesRouter);
  app.use('/api/session', sessionRouter);

  // ── Health check ───────────────────────────────────────
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, version: '1.0.0', ts: Date.now() });
  });

  // ── 404 handler ────────────────────────────────────────
  app.use((_req, res) => {
    res.status(404).json({ success: false, error: 'Not found' });
  });

  // ── Error handler ──────────────────────────────────────
  app.use(
    (
      err: Error & { status?: number },
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      console.error('[Server] Unhandled error:', err.message);
      res.status(err.status ?? 500).json({ success: false, error: err.message });
    },
  );

  return { app, httpServer };
}

export function startServer(
  settings: AppSettings,
  onReady: (port: number) => void,
): { httpServer: ReturnType<typeof createServer>; stop: () => void } {
  const { httpServer } = createApp(settings);

  // Attach WebSocket
  wsServer.attach(httpServer);

  const server = httpServer.listen(settings.serverPort, settings.serverHost, () => {
    onReady(settings.serverPort);
  });

  server.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`[Server] Port ${settings.serverPort} is in use`);
    } else {
      console.error('[Server] Error:', err.message);
    }
  });

  return {
    httpServer: server,
    stop: () => {
      wsServer.stop();
      server.close();
    },
  };
}
