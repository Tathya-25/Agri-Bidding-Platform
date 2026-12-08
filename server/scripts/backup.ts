// `npm run backup`: consistent online snapshot of the SQLite DB into DATA_DIR/backups/.
// Safe while the server is running (VACUUM INTO reads a consistent snapshot).
// Uploaded photos live in DATA_DIR/uploads/: copy that folder alongside for a full backup.
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.ts';
import { openDatabase } from '../db/connection.ts';

if (!fs.existsSync(config.dbPath)) {
  console.error(`No database at ${config.dbPath}; nothing to back up.`);
  process.exit(1);
}

fs.mkdirSync(config.backupsDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const target = path.join(config.backupsDir, `agribids-${stamp}.db`);

const db = openDatabase(config.dbPath);
try {
  db.prepare('VACUUM INTO ?').run(target);
} finally {
  db.close();
}
console.log(`Backup written to ${target}`);
