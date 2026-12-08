import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cookieParser from 'cookie-parser';
import { apiNotFound, errorHandler } from './middleware/errors.ts';
import { healthRouter } from './routes/health.ts';

export interface AppOptions {
  /** Built Vite frontend to serve; skipped if the folder has no index.html. */
  distDir?: string;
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
  api.use('/health', healthRouter);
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
