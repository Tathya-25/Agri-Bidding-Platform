import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * SQLite access via Node's built-in `node:sqlite` (no native build step, so
 * `npm install` cannot fail on the deployment laptops). All services go through
 * `getDb()` and `runInImmediateTransaction()` so the driver stays swappable.
 */
export type Db = DatabaseSync;

let instance: Db | null = null;

export function openDatabase(dbPath: string): Db {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
  `);
  return db;
}

/** Opens the process-wide connection. Call once at startup. */
export function initDb(dbPath: string): Db {
  if (instance) return instance;
  instance = openDatabase(dbPath);
  return instance;
}

export function getDb(): Db {
  if (!instance) throw new Error('Database not initialised: call initDb() first.');
  return instance;
}

export function closeDb(): void {
  if (instance) {
    instance.close();
    instance = null;
  }
}

/**
 * Runs `fn` inside `BEGIN IMMEDIATE ... COMMIT`, taking SQLite's write lock up
 * front so check-then-write sequences (e.g. accepting a bid) cannot interleave
 * with another writer. Any throw rolls back and is re-thrown unchanged.
 * Nesting is a bug (SQLite has no nested BEGIN), so it throws loudly.
 */
export function runInImmediateTransaction<T>(db: Db, fn: () => T): T {
  if (db.isTransaction) {
    throw new Error('runInImmediateTransaction called inside an open transaction.');
  }
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw err;
  }
}
