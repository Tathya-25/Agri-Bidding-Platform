import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cookieParser from 'cookie-parser';
import { apiNotFound, errorHandler } from './middleware/errors.ts';
import { config } from './config.ts';
import { loadSession } from './middleware/auth.ts';
import { requireCsrfHeader } from './middleware/csrf.ts';
import { createAuthRouter } from './routes/auth.ts';
import { healthRouter } from './routes/health.ts';
import { legalRouter } from './routes/legal.ts';

export interface AppOptions {
  /** Built Vite frontend to serve; skipped if the folder has no index.html. */
  distDir?: string;
  /** Offer seeded demo logins (GET /api/auth/demo-accounts). Defaults to DEMO_MODE. */
  demoMode?: boolean;
  /** Tests only: mount extra routes on /api (after CSRF + session middleware, before the JSON 404). */
  extraApiRoutes?: (api: express.Router) => void;
}

/** Builds the Express app without listening, so tests can drive it directly. */
export function createApp(options: AppOptions = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 'loopback');

  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  // ---- API ----
  const api = express.Router();
  api.use(requireCsrfHeader);
  api.use(loadSession);
  api.use('/health', healthRouter);
  api.use('/auth', createAuthRouter({ demoMode: options.demoMode ?? config.demoMode }));
  api.use('/legal', legalRouter);
  options.extraApiRoutes?.(api);
  api.use(apiNotFound);
  app.use('/api', api);

  // ---- Built frontend (production) ----
  const indexHtml = options.distDir ? path.join(options.distDir, 'index.html') : null;
  if (options.distDir && indexHtml && fs.existsSync(indexHtml)) {
    app.use(express.static(options.distDir, { index: false, maxAge: '1h' }));
    // SPA fallback: any other GET that accepts HTML gets index.html (client-side routing).
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/media/') || !req.accepts('html')) return next();
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(indexHtml);
    });
  }

  app.use(errorHandler);
  return app;
}
