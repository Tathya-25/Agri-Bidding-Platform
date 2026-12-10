import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase } from '../db/connection.ts';
import { migrate } from '../db/migrate.ts';
import { DEMO_PASSWORD } from '../db/demo.ts';
import { hasNonDemoUsers, seedDemoData } from '../db/seed.ts';
import { checkCredentials, hashPassword } from '../services/auth.ts';

test('seed fills every view, is idempotent, and its demo users can log in', async () => {
  const db = openDatabase(':memory:');
  migrate(db);
  const uploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agribids-seed-'));
  try {
    const passwordHash = await hashPassword(DEMO_PASSWORD);
    const first = seedDemoData(db, { uploadsDir, passwordHash });
    const second = seedDemoData(db, { uploadsDir, passwordHash });
    assert.deepEqual(second, first, 'reseeding yields the same dataset');

    const s = second;
    assert.equal(s.users, 5);
    assert.ok(s.workOrders.open >= 2);
    assert.equal(s.workOrders.expired, 1);
    assert.equal(s.contracts.active, 1);
    assert.equal(s.contracts.submitted_for_review, 1);
    assert.ok(s.contracts.verified >= 2);
    assert.equal(s.reviews, s.contracts.verified);

    const count = (sql: string) => Number((db.prepare(sql).get() as { n: number }).n);
    assert.equal(count(`SELECT COUNT(*) AS n FROM users WHERE role = 'producer'`), 2);
    assert.equal(count(`SELECT COUNT(*) AS n FROM users WHERE role = 'bidder'`), 3);
    // At least two open orders have pending bids, all with future deadlines.
    assert.ok(
      count(`SELECT COUNT(DISTINCT w.id) AS n FROM work_orders w JOIN bids b ON b.work_order_id = w.id
             WHERE w.status = 'open' AND b.status = 'pending'`) >= 2,
    );
    assert.equal(count(`SELECT COUNT(*) AS n FROM work_orders WHERE status = 'open' AND bidding_closes_at <= ${Date.now()}`), 0);
    // No pending bid is left on a non-open order.
    assert.equal(count(`SELECT COUNT(*) AS n FROM bids b JOIN work_orders w ON w.id = b.work_order_id WHERE b.status = 'pending' AND w.status <> 'open'`), 0);
    // Verified outcomes are mixed.
    assert.equal(count(`SELECT COUNT(DISTINCT verification_outcome) AS n FROM contracts WHERE status = 'verified'`), 3);
    // The submitted contract has a proof photo; every user accepted Terms at registration.
    assert.equal(
      count(`SELECT COUNT(*) AS n FROM submission_photos p JOIN completion_submissions cs ON cs.id = p.submission_id
             JOIN contracts c ON c.id = cs.contract_id WHERE c.status = 'submitted_for_review'`),
      1,
    );
    assert.equal(count(`SELECT COUNT(*) AS n FROM legal_acceptances WHERE context = 'registration'`), 5);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);

    // Notifications about a contract open it, and belong to one of its two parties.
    const about = `FROM notifications n WHERE n.type IN ('bid_accepted', 'submission', 'verified')`;
    assert.ok(count(`SELECT COUNT(*) AS n ${about}`) >= 5);
    assert.equal(
      count(`SELECT COUNT(*) AS n ${about} AND NOT EXISTS (
               SELECT 1 FROM contracts c WHERE n.link = '/contracts/' || c.id AND n.user_id IN (c.producer_id, c.contractor_id))`),
      0,
    );

    // Every referenced image exists on disk, and stale files from the first run were removed.
    const images = db.prepare(`SELECT image_path AS f FROM work_orders UNION ALL SELECT file_name AS f FROM submission_photos`).all() as { f: string }[];
    for (const { f } of images) assert.ok(fs.existsSync(path.join(uploadsDir, f)), f);
    const onDisk = ['orders', 'proofs'].flatMap((d) => fs.readdirSync(path.join(uploadsDir, d)));
    assert.equal(onDisk.length, images.length);
    assert.equal(s.files, images.length);

    assert.ok(await checkCredentials(db, 'karan@agribids.demo', DEMO_PASSWORD));
    assert.ok(await checkCredentials(db, 'RAJESH@agribids.demo', DEMO_PASSWORD));
    assert.equal(await checkCredentials(db, 'karan@agribids.demo', 'wrong-password'), null);

    // Guard used by `npm run seed`: real accounts block a wipe.
    assert.equal(hasNonDemoUsers(db), false);
    db.prepare(`INSERT INTO users (id, email, password_hash, role, display_name, created_at) VALUES ('real', 'farmer@gmail.com', 'x', 'producer', 'Real', 0)`).run();
    assert.equal(hasNonDemoUsers(db), true);
  } finally {
    db.close();
    fs.rmSync(uploadsDir, { recursive: true, force: true });
  }
});
