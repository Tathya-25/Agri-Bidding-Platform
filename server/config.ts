import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

// .env.local wins over .env (dotenv does not overwrite keys that are already set).
dotenv.config({ path: ['.env.local', '.env'], quiet: true });

const boolFromEnv = z
  .enum(['true', 'false', '1', '0', ''])
  .optional()
  .transform((v) => v === 'true' || v === '1');

const EnvSchema = z.object({
  NODE_ENV: z.string().default('development'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65535).default(8080),
  DATA_DIR: z.string().default('./data'),
  SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(14),
  COOKIE_SECURE: boolFromEnv,
  DEMO_MODE: boolFromEnv,
  GEMINI_API_KEY: z.string().optional().default(''),
  GEMINI_MODEL: z.string().default('gemini-3.5-flash-lite'),
});

const parsed = EnvSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:', z.prettifyError(parsed.error));
  process.exit(1);
}

const env = parsed.data;
const dataDir = path.resolve(env.DATA_DIR);

export const config = {
  env: env.NODE_ENV,
  isProduction: env.NODE_ENV === 'production',
  host: env.HOST,
  port: env.PORT,
  dataDir,
  dbPath: path.join(dataDir, 'agribids.db'),
  uploadsDir: path.join(dataDir, 'uploads'),
  backupsDir: path.join(dataDir, 'backups'),
  distDir: path.resolve('dist'),
  sessionTtlMs: env.SESSION_TTL_DAYS * 24 * 60 * 60 * 1000,
  cookieSecure: env.COOKIE_SECURE,
  demoMode: env.DEMO_MODE,
  geminiApiKey: env.GEMINI_API_KEY,
  geminiModel: env.GEMINI_MODEL,
} as const;

export type AppConfig = typeof config;
