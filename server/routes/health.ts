import { Router } from 'express';
import { getDb } from '../db/connection.ts';
import { getSchemaVersion } from '../db/migrate.ts';
import type { HealthResponse } from '../../shared/types.ts';

export const healthRouter = Router();

const startedAt = Date.now();

healthRouter.get('/', (_req, res) => {
  let dbOk = false;
  let schemaVersion: number | null = null;
  try {
    const db = getDb();
    db.prepare('SELECT 1').get();
    schemaVersion = getSchemaVersion(db);
    dbOk = true;
  } catch (err) {
    console.error('Health check: database error', err);
  }

  const body: HealthResponse = {
    status: dbOk ? 'ok' : 'degraded',
    db: dbOk ? 'ok' : 'error',
    schemaVersion,
    uptimeSec: Math.round((Date.now() - startedAt) / 1000),
    time: Date.now(),
  };
  res.status(dbOk ? 200 : 503).json(body);
});
