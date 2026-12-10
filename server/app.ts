import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cookieParser from 'cookie-parser';
import { apiNotFound, errorHandler } from './middleware/errors.ts';
import { config } from './config.ts';
import { loadSession } from './middleware/auth.ts';
import { requireCsrfHeader } from './middleware/csrf.ts';
import { createAuthRouter } from './routes/auth.ts';
import { bidsRouter } from './routes/bids.ts';
import { createContractsRouter } from './routes/contracts.ts';
import { healthRouter } from './routes/health.ts';
import { legalRouter } from './routes/legal.ts';
import { createMediaRouter } from './routes/media.ts';
import { notificationsRouter } from './routes/notifications.ts';
import { usersRouter } from './routes/users.ts';
import { createWorkOrdersRouter } from './routes/workOrders.ts';
import { createExpirySweep } from './services/expiry.ts';
import { createGeminiBackend, type GeminiBackend } from './services/ranking/gemini.ts';

export interface AppOptions {
  /** Built Vite frontend to serve; skipped if the folder has no index.html. */
  distDir?: string;
  /** Offer seeded demo logins (GET /api/auth/demo-accounts). Defaults to DEMO_MODE. */
  demoMode?: boolean;
  /** Where uploaded files live. Defaults to DATA_DIR/uploads; tests use a temp folder. */
  uploadsDir?: string;
  /** Gemini for AI Assist, or null for offline scoring only. Defaults to GEMINI_API_KEY; tests pass a fake. */
  gemini?: GeminiBackend | null;
}

const geminiFromConfig = () => (config.geminiApiKey ? createGeminiBackend(config.geminiApiKey, config.geminiModel) : null);

/** Builds the Express app without listening, so tests can drive it directly. */
export function createApp(options: AppOptions = {}) {
  const uploadsDir = options.uploadsDir ?? config.uploadsDir;
  const gemini = options.gemini === undefined ? geminiFromConfig() : options.gemini;
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 'loopback');

  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  // ---- API ----
  const api = express.Router();
  api.use(requireCsrfHeader);
  api.use(loadSession);
  api.use(createExpirySweep());
  api.use('/health', healthRouter);
  api.use('/auth', createAuthRouter({ demoMode: options.demoMode ?? config.demoMode }));
  api.use('/legal', legalRouter);
  api.use('/work-orders', createWorkOrdersRouter({ uploadsDir, gemini }));
  api.use('/bids', bidsRouter);
  api.use('/contracts', createContractsRouter({ uploadsDir }));
  api.use('/users', usersRouter);
  api.use('/notifications', notificationsRouter);
  api.use(apiNotFound);
  app.use('/api', api);

  // ---- Uploaded files ----
  app.use('/media', loadSession, createMediaRouter({ uploadsDir }));

  // ---- Built frontend (production) ----
  const indexHtml = options.distDir ? path.join(options.distDir, 'index.html') : null;
  if (options.distDir && indexHtml && fs.existsSync(indexHtml)) {
    app.use(express.static(options.distDir, { index: false, maxAge: '1h' }));
    // SPA fallback: any other GET that accepts HTML gets index.html (client-side routing).
    app.get('*', (req, res, next) => {
      if (!req.accepts('html')) return next();
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(indexHtml);
    });
  }

  app.use(errorHandler);
  return app;
}
