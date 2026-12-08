import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { closeDb, initDb, openDatabase, runInImmediateTransaction } from '../db/connection.ts';
import { getSchemaVersion, migrate } from '../db/migrate.ts';
import { createApp } from '../app.ts';

function freshDb() {
  const db = openDatabase(':memory:');
  migrate(db);
  return db;
}

test('migrations apply once and are idempotent', () => {
  const db = openDatabase(':memory:');
  const first = migrate(db);
  assert.equal(first.from, 0);
  assert.ok(first.to >= 1);
  const second = migrate(db);
  assert.equal(second.from, second.to);
  assert.equal(getSchemaVersion(db), first.to);
  db.close();
});

test('runInImmediateTransaction commits on success and rolls back on throw', () => {
  const db = freshDb();
  const insertUser = (id: string, email: string) =>
    db
      .prepare(
        `INSERT INTO users (id, email, password_hash, role, display_name, created_at)
         VALUES (?, ?, 'x', 'producer', 'P', 0)`,
      )
      .run(id, email);

  runInImmediateTransaction(db, () => insertUser('u1', 'a@x.in'));
  assert.throws(() =>
    runInImmediateTransaction(db, () => {
      insertUser('u2', 'b@x.in');
      throw new Error('boom');
    }),
  /boom/);

  const ids = db.prepare('SELECT id FROM users ORDER BY id').all().map((r) => r.id);
  assert.deepEqual(ids, ['u1']);
  assert.equal(db.isTransaction, false);
  db.close();
});

test('nested transactions are rejected loudly', () => {
  const db = freshDb();
  assert.throws(
    () => runInImmediateTransaction(db, () => runInImmediateTransaction(db, () => 1)),
    /inside an open transaction/,
  );
  assert.equal(db.isTransaction, false);
  db.close();
});

test('schema enforces at most one accepted bid per work order', () => {
  const db = freshDb();
  db.exec(`
    INSERT INTO users (id, email, password_hash, role, display_name, created_at) VALUES
      ('p', 'p@x.in', 'x', 'producer', 'P', 0),
      ('b1', 'b1@x.in', 'x', 'bidder', 'B1', 0),
      ('b2', 'b2@x.in', 'x', 'bidder', 'B2', 0);
    INSERT INTO work_orders (id, producer_id, title, crop_type, area_acres, village, district, state,
                             bidding_closes_at, created_at, updated_at)
      VALUES ('w', 'p', 'Wheat harvest', 'Wheat', 10, 'V', 'D', 'S', 9999999999999, 0, 0);
    INSERT INTO bids (id, work_order_id, bidder_id, amount_inr, status, created_at) VALUES
      ('bid1', 'w', 'b1', 1000, 'accepted', 0),
      ('bid2', 'w', 'b2', 900, 'pending', 0);
  `);
  assert.throws(() => db.exec(`UPDATE bids SET status = 'accepted' WHERE id = 'bid2'`), /UNIQUE/);
  // and one bid per bidder per order
  assert.throws(
    () => db.exec(`INSERT INTO bids (id, work_order_id, bidder_id, amount_inr, created_at) VALUES ('bid3', 'w', 'b1', 5, 0)`),
    /UNIQUE/,
  );
  db.close();
});

test('GET /api/health reports db ok; unknown /api route is a JSON 404', async () => {
  const db = initDb(':memory:');
  migrate(db);
  const server = createApp().listen(0);
  after(() => {
    server.close();
    closeDb();
  });
  const { port } = server.address() as AddressInfo;
  const base = `http://127.0.0.1:${port}`;

  const health = await fetch(`${base}/api/health`);
  assert.equal(health.status, 200);
  const body = await health.json();
  assert.equal(body.status, 'ok');
  assert.equal(body.db, 'ok');
  assert.ok(body.schemaVersion >= 1);

  const missing = await fetch(`${base}/api/nope`);
  assert.equal(missing.status, 404);
  assert.equal((await missing.json()).error.code, 'NOT_FOUND');
});
