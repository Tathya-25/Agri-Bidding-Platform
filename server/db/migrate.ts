import fs from 'node:fs';
import path from 'node:path';
import { type Db, runInImmediateTransaction } from './connection.ts';

const MIGRATIONS_DIR = path.join(import.meta.dirname, 'migrations');

/** Files named `NNN_description.sql`, applied in numeric order. */
function listMigrations(): { version: number; file: string }[] {
  return fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => /^\d{3}_.+\.sql$/.test(f))
    .map((file) => ({ version: Number(file.slice(0, 3)), file }))
    .sort((a, b) => a.version - b.version);
}

export function getSchemaVersion(db: Db): number {
  const row = db.prepare('PRAGMA user_version').get() as { user_version: number };
  return row.user_version;
}

/**
 * Applies every migration newer than `PRAGMA user_version`, each in its own
 * transaction together with the version bump, so a crash mid-migration
 * leaves the DB at the previous version.
 */
export function migrate(db: Db): { from: number; to: number } {
  const from = getSchemaVersion(db);
  let current = from;
  for (const { version, file } of listMigrations()) {
    if (version <= current) continue;
    if (version !== current + 1) {
      throw new Error(`Migration gap: at v${current}, next file is ${file}.`);
    }
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
    runInImmediateTransaction(db, () => {
      db.exec(sql);
      db.exec(`PRAGMA user_version = ${version}`);
    });
    current = version;
  }
  return { from, to: current };
}
