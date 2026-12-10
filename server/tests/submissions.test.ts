import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getDb } from '../db/connection.ts';
import { proofPlaceholderSvg } from '../db/seedAssets.ts';
import { MAX_IMAGE_BYTES, MAX_PROOF_PHOTOS } from '../../shared/constants.ts';
import type { ContractDetail, NotificationsResponse } from '../../shared/types.ts';
import {
  assertError,
  Client,
  countRows,
  IMAGE_BYTES,
  imageFile,
  jpegs,
  proofForm,
  registerUser,
  startJob,
  startTestApp,
  statusOf,
  submitProof,
  verify,
  type TestApp,
} from './helpers.ts';

let app: TestApp;
let producer: Client;
let contractor: Client;
let otherProducer: Client;
let otherBidder: Client;

before(async () => {
  app = startTestApp();
  producer = (await registerUser(app.base, { role: 'producer', displayName: 'Asha' })).client;
  contractor = (await registerUser(app.base, { role: 'bidder', displayName: 'Chand', orgName: 'Chand Combines' })).client;
  otherProducer = (await registerUser(app.base, { role: 'producer' })).client;
  otherBidder = (await registerUser(app.base, { role: 'bidder' })).client;
});
after(() => app.close());

const proofsDir = () => path.join(app.uploadsDir, 'proofs');
const proofFiles = () => (fs.existsSync(proofsDir()) ? fs.readdirSync(proofsDir()) : []);
const submit = (client: Client, contractId: string, form: FormData) => client.request('POST', `/api/contracts/${contractId}/submission`, form);
const detail = async (client: Client, contractId: string) =>
  (await (await client.request('GET', `/api/contracts/${contractId}`)).json()).contract as ContractDetail;
const submissionsFor = (contractId: string) => countRows('SELECT COUNT(*) AS n FROM completion_submissions WHERE contract_id = ?', contractId);
const submissionNotices = (contractId: string) =>
  countRows(`SELECT COUNT(*) AS n FROM notifications WHERE type = 'submission' AND link = ?`, `/contracts/${contractId}`);

test('the workspace of a new contract: both parties, nothing submitted yet', async () => {
  const { contractId, orderId } = await startJob(producer, contractor, { title: 'Wheat job', amountInr: 21000 });
  for (const [client, viewer] of [[producer, 'producer'], [contractor, 'contractor']] as const) {
    const c = await detail(client, contractId);
    assert.deepEqual([c.viewer, c.status, c.agreedAmountInr, c.order.id], [viewer, 'active', 21000, orderId]);
    assert.deepEqual([c.submission, c.review, c.verificationOutcome, c.verifiedAt], [null, null, null, null]);
    assert.equal(c.order.producer.displayName, 'Asha');
    assert.equal(c.contractor.orgName, 'Chand Combines');
    assert.match(c.liabilitySummary.heading, /intermediary/);
    assert.ok(c.liabilitySummary.points.length > 0);
  }
});

test('submitting proof saves the note and photos, and hands the contract to the Producer', async () => {
  const { contractId } = await startJob(producer, contractor, { title: 'Proof job' });
  const photos = [
    imageFile(IMAGE_BYTES.jpeg, 'image/jpeg', '../../evil.exe'),
    imageFile(IMAGE_BYTES.png, 'image/png', 'b.png'),
    imageFile(IMAGE_BYTES.webp, 'image/webp', 'c.webp'),
  ];
  const c = await submitProof(contractor, contractId, proofForm(photos, '  All 10 acres done.  '));
  assert.equal(c.status, 'submitted_for_review');
  assert.equal(c.submission!.note, 'All 10 acres done.');
  assert.equal(c.submission!.photos.length, 3);

  // Photos come back in upload order, named by the server.
  const rows = getDb()
    .prepare(
      `SELECT p.file_name, p.mime, p.size_bytes FROM submission_photos p JOIN completion_submissions s ON s.id = p.submission_id
        WHERE s.contract_id = ? ORDER BY p.rowid`,
    )
    .all(contractId) as { file_name: string; mime: string; size_bytes: number }[];
  assert.deepEqual(rows.map((r) => r.mime), ['image/jpeg', 'image/png', 'image/webp']);
  for (const r of rows) {
    assert.match(r.file_name, /^proofs\/[0-9a-f-]{36}\.(jpg|png|webp)$/);
    assert.equal(fs.statSync(path.join(app.uploadsDir, r.file_name)).size, r.size_bytes);
  }

  const row = getDb().prepare('SELECT status, submitted_at, verified_at FROM contracts WHERE id = ?').get(contractId) as Record<string, unknown>;
  assert.equal(row.status, 'submitted_for_review');
  assert.equal(row.submitted_at, c.submission!.submittedAt);
  assert.equal(row.verified_at, null);

  const { notifications } = (await (await producer.request('GET', '/api/notifications')).json()) as NotificationsResponse;
  const [notice] = notifications;
  assert.deepEqual([notice.type, notice.link], ['submission', `/contracts/${contractId}`]);
  assert.match(notice.body!, /Chand submitted harvesting proof for review: Proof job/);
  assert.equal(submissionNotices(contractId), 1, 'only the Producer is told');
});

test('the note is optional; 1 to 5 photos are accepted', async () => {
  for (const count of [1, MAX_PROOF_PHOTOS]) {
    const { contractId } = await startJob(producer, contractor);
    const c = await submitProof(contractor, contractId, proofForm(jpegs(count)));
    assert.deepEqual([c.submission!.note, c.submission!.photos.length], [null, count]);
  }
});

test('no photos, too many, fake or oversized ones are refused, with nothing written', async () => {
  const { contractId } = await startJob(producer, contractor);
  const files = proofFiles().length;
  const [good] = jpegs(1);
  const fakeJpeg = imageFile(IMAGE_BYTES.svg, 'image/jpeg', 'fake.jpg');
  const tooBig = imageFile(Buffer.concat([IMAGE_BYTES.jpeg, Buffer.alloc(MAX_IMAGE_BYTES)]), 'image/jpeg', 'big.jpg');

  await assertError(await submit(contractor, contractId, proofForm([], 'note only')), 400, 'PHOTOS_REQUIRED');
  await assertError(await contractor.request('POST', `/api/contracts/${contractId}/submission`, { note: 'JSON' }), 400, 'PHOTOS_REQUIRED');
  await assertError(await submit(contractor, contractId, proofForm(jpegs(6))), 400, 'TOO_MANY_PHOTOS');
  await assertError(await submit(contractor, contractId, proofForm([imageFile(IMAGE_BYTES.svg, 'image/svg+xml', 'a.svg')])), 415, 'UNSUPPORTED_IMAGE_TYPE');
  await assertError(await submit(contractor, contractId, proofForm([fakeJpeg])), 415, 'UNSUPPORTED_IMAGE_TYPE');
  // One bad photo refuses the good ones sent with it.
  await assertError(await submit(contractor, contractId, proofForm([good, good, fakeJpeg])), 415, 'UNSUPPORTED_IMAGE_TYPE');
  await assertError(await submit(contractor, contractId, proofForm([good, tooBig])), 413, 'FILE_TOO_LARGE');
  await assertError(await submit(contractor, contractId, proofForm([good], 'x'.repeat(1001))), 400, 'VALIDATION_ERROR');
  const wrongField = new FormData();
  wrongField.append('image', good);
  await assertError(await submit(contractor, contractId, wrongField), 400);

  assert.equal(proofFiles().length, files);
  assert.equal(statusOf('contracts', contractId), 'active');
  assert.equal(submissionsFor(contractId), 0);
  assert.equal(submissionNotices(contractId), 0);

  // And the contract is none the worse for it.
  await submitProof(contractor, contractId);
});

test('only this contract\'s Contractor can submit, and only once', async () => {
  const { contractId } = await startJob(producer, contractor);
  const form = () => proofForm(jpegs(1));
  const before = proofFiles().length;
  await assertError(await submit(new Client(app.base), contractId, form()), 401, 'UNAUTHENTICATED');
  for (const outsider of [producer, otherProducer, otherBidder]) {
    await assertError(await submit(outsider, contractId, form()), 403, 'FORBIDDEN');
  }
  await assertError(await submit(contractor, 'nope', form()), 404, 'CONTRACT_NOT_FOUND');
  // Permission is settled first: a bad form does not turn the 403 into something else.
  await assertError(await submit(producer, contractId, proofForm([])), 403, 'FORBIDDEN');
  assert.equal(proofFiles().length, before);

  await submitProof(contractor, contractId);
  await assertError(await submit(contractor, contractId, form()), 409, 'CONTRACT_NOT_ACTIVE');
  await verify(producer, contractId);
  await assertError(await submit(contractor, contractId, form()), 409, 'CONTRACT_NOT_ACTIVE');
  assert.equal(proofFiles().length, before + 1);
  assert.equal(submissionsFor(contractId), 1);
});

test('two submissions at the same moment: one wins, and the other leaves no files', async () => {
  const { contractId } = await startJob(producer, contractor);
  const before = proofFiles().length;
  const results = await Promise.all([2, 2].map((n) => submit(contractor, contractId, proofForm(jpegs(n)))));
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  assert.equal(submissionsFor(contractId), 1);
  assert.equal(submissionNotices(contractId), 1);
  assert.equal(proofFiles().length, before + 2);
});

test('if the database write fails, everything is undone and the photos are removed', async () => {
  const { contractId } = await startJob(producer, contractor);
  const before = proofFiles().length;
  const db = getDb();
  // The notification is the last row written.
  db.exec(`CREATE TRIGGER fail_submit BEFORE INSERT ON notifications WHEN NEW.type = 'submission' BEGIN SELECT RAISE(ABORT, 'forced failure'); END`);
  const { error } = console;
  console.error = () => {}; // the 500 below is expected
  try {
    await assertError(await submit(contractor, contractId, proofForm(jpegs(3))), 500, 'INTERNAL');
  } finally {
    console.error = error;
    db.exec('DROP TRIGGER fail_submit');
  }
  assert.equal(proofFiles().length, before);
  assert.equal(statusOf('contracts', contractId), 'active');
  assert.equal(submissionsFor(contractId), 0);
});

test('proof photos are for the two parties only', async () => {
  const { contractId } = await startJob(producer, contractor);
  const { submission } = await submitProof(contractor, contractId, proofForm([imageFile(IMAGE_BYTES.png, 'image/png', 'a.png')]));
  const [{ url, isPlaceholder }] = submission!.photos;
  assert.equal(isPlaceholder, false);

  for (const party of [producer, contractor]) {
    const res = await party.request('GET', url);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'image/png');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    // Re-checked on every view, so a shared computer's cache cannot show it to the next user.
    assert.equal(res.headers.get('cache-control'), 'private, no-cache');
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), IMAGE_BYTES.png);
  }
  for (const outsider of [otherProducer, otherBidder]) await assertError(await outsider.request('GET', url), 403, 'FORBIDDEN');
  await assertError(await new Client(app.base).request('GET', url), 401, 'UNAUTHENTICATED');

  // A photo is only reachable through its own contract.
  const elsewhere = await startJob(producer, contractor);
  await assertError(await producer.request('GET', url.replace(contractId, elsewhere.contractId)), 404, 'PHOTO_NOT_FOUND');
  await assertError(await producer.request('GET', url.replace(contractId, 'nope')), 404, 'CONTRACT_NOT_FOUND');
  await assertError(await producer.request('GET', `/api/contracts/${contractId}/photos/nope`), 404, 'PHOTO_NOT_FOUND');

  // A file that has gone missing from the disk is a plain 404.
  for (const name of proofFiles()) fs.rmSync(path.join(proofsDir(), name));
  await assertError(await producer.request('GET', url), 404, 'NOT_FOUND');
});

test('seeded SVG proofs are served, but cannot run scripts', async () => {
  const { contractId } = await startJob(producer, contractor);
  await submitProof(contractor, contractId);
  const name = `proofs/${crypto.randomUUID()}.svg`;
  fs.writeFileSync(path.join(app.uploadsDir, name), proofPlaceholderSvg('Jagraon'));
  getDb()
    .prepare(
      `UPDATE submission_photos SET file_name = ?, mime = 'image/svg+xml'
        WHERE submission_id = (SELECT id FROM completion_submissions WHERE contract_id = ?)`,
    )
    .run(name, contractId);

  const [photo] = (await detail(producer, contractId)).submission!.photos;
  assert.equal(photo.isPlaceholder, true);
  const res = await producer.request('GET', photo.url);
  assert.equal(res.headers.get('content-type'), 'image/svg+xml');
  assert.match(res.headers.get('content-security-policy')!, /default-src 'none'.*sandbox/);
});
