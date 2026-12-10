import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { config } from './config.ts';
import { closeDb, initDb } from './db/connection.ts';
import { migrate } from './db/migrate.ts';
import { createApp } from './app.ts';
import { purgeExpiredSessions } from './services/auth.ts';

function lanAddresses(): string[] {
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((a): a is os.NetworkInterfaceInfo => !!a && a.family === 'IPv4' && !a.internal)
    .map((a) => a.address);
}

const db = initDb(config.dbPath);
const { from, to } = migrate(db);
console.log(`[db] ${config.dbPath} (schema v${from}${from !== to ? ` → v${to}` : ''})`);
const purged = purgeExpiredSessions(db);
if (purged) console.log(`[db] removed ${purged} expired session(s)`);

fs.mkdirSync(config.uploadsDir, { recursive: true });

const app = createApp({ distDir: config.distDir });
const hasFrontend = fs.existsSync(path.join(config.distDir, 'index.html'));

const server = app.listen(config.port, config.host, () => {
  console.log(`[api] listening on http://localhost:${config.port}`);
  if (config.host === '0.0.0.0') {
    for (const ip of lanAddresses()) console.log(`[api] LAN: http://${ip}:${config.port}`);
  }
  console.log(`[ai] bid ranking: ${config.geminiApiKey ? `Gemini (${config.geminiModel})` : 'offline scoring (no GEMINI_API_KEY)'}`);
  if (!hasFrontend) {
    console.log('[web] no dist/ build found: API only. Run `npm run build` (prod) or `npm run dev` (Vite on :3000).');
  }
});

let shuttingDown = false;
function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[api] ${signal} received, shutting down...`);
  server.close(() => {
    closeDb();
    process.exit(0);
  });
  // Don't hang forever on keep-alive connections.
  setTimeout(() => {
    closeDb();
    process.exit(0);
  }, 3000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
