import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getDb } from '../db/connection.ts';
import type { MyOrdersResponse, WorkOrderForBidder } from '../../shared/types.ts';
import {
  acceptBid,
  assertError,
  Client,
  countRows,
  DAY,
  IMAGE_BYTES,
  imageFile,
  orderForm,
  postBid,
  postOrder,
  registerUser,
  startTestApp,
  statusOf,
  type TestApp,
} from './helpers.ts';

let app: TestApp;
let producer: Client;
let producerId: string;
let otherProducer: Client;
let bidder: Client;

before(async () => {
  app = startTestApp();
  const p = await registerUser(app.base, { role: 'producer', displayName: 'Rajesh', orgName: 'Patel Farms' });
  producer = p.client;
  producerId = p.me.user.id;
  otherProducer = (await registerUser(app.base, { role: 'producer' })).client;
  bidder = (await registerUser(app.base, { role: 'bidder' })).client;
});
after(() => app.close());

const countOrders = () => countRows('SELECT COUNT(*) AS n FROM work_orders');
const uploadedFiles = () => {
  const dir = path.join(app.uploadsDir, 'orders');
  return fs.existsSync(dir) ? fs.readdirSync(dir) : [];
};

test('RBAC: only a producer can post a work order', async () => {
  const before = countOrders();
  await assertError(await bidder.request('POST', '/api/work-orders', orderForm()), 403, 'FORBIDDEN');
  // A crafted role field changes nothing.
  await assertError(await bidder.request('POST', '/api/work-orders', orderForm({ role: 'producer' })), 403, 'FORBIDDEN');
  await assertError(await new Client(app.base).request('POST', '/api/work-orders', orderForm()), 401, 'UNAUTHENTICATED');
  // CSRF protection covers multipart forms too, which a cross-site page could otherwise submit.
  await assertError(await producer.request('POST', '/api/work-orders', orderForm(), { csrf: false }), 403, 'CSRF_HEADER_MISSING');
  assert.equal(countOrders(), before);
});

test('posting an order saves it and records the Terms acceptance for that order', async () => {
  const order = await postOrder(producer);
  assert.equal(order.status, 'open');
  assert.equal(order.title, 'Wheat harvesting – 10 acres', 'title defaults from crop and area');
  assert.equal(order.locationNote, 'Near the canal bridge');
  assert.equal(order.description, null);
  assert.equal(order.imageUrl, null);
  assert.equal(order.bidCount, 0);
  assert.deepEqual(order.producer, { displayName: 'Rajesh', orgName: 'Patel Farms' });

  const acceptances = getDb()
    .prepare(`SELECT * FROM legal_acceptances WHERE context = 'post_order' AND subject_id = ?`)
    .all(order.id) as Record<string, unknown>[];
  assert.equal(acceptances.length, 1);
  assert.equal(acceptances[0].user_id, producerId);
  assert.equal(acceptances[0].policy_key, 'producer_terms');
  assert.equal(acceptances[0].policy_version, 'v1');
});

test('invalid orders are refused and leave neither a row nor a file behind', async () => {
  const now = Date.now();
  const before = countOrders();
  const filesBefore = uploadedFiles().length;
  const photo = () => imageFile(IMAGE_BYTES.jpeg, 'image/jpeg', 'field.jpg');

  const cases: [string, Record<string, string | number | undefined>][] = [
    ['stale terms', { termsVersion: 'v0' }],
    ['no terms', { termsVersion: undefined }],
    ['no village', { village: '   ' }],
    ['no district', { district: undefined }],
    ['no state', { state: undefined }],
    ['zero area', { areaAcres: 0 }],
    ['empty area', { areaAcres: '' }],
    ['text area', { areaAcres: 'ten' }],
    ['past deadline', { biddingClosesAt: now - 1000 }],
    ['deadline too far away', { biddingClosesAt: now + 91 * DAY, harvestWindowEnd: now + 120 * DAY }],
    ['deadline after the harvest window', { biddingClosesAt: now + 9 * DAY }],
    ['window ends before it starts', { harvestWindowStart: now + 7 * DAY, harvestWindowEnd: now + 6 * DAY }],
    ['missing window', { harvestWindowStart: undefined }],
  ];
  for (const [name, overrides] of cases) {
    const res = await producer.request('POST', '/api/work-orders', orderForm(overrides, photo()));
    assert.equal(res.status, 400, name);
  }
  assert.equal(countOrders(), before);
  assert.equal(uploadedFiles().length, filesBefore);
});

test('a failed database write removes the photo saved for it', async () => {
  const filesBefore = uploadedFiles().length;
  getDb().exec(`CREATE TRIGGER fail_insert BEFORE INSERT ON work_orders BEGIN SELECT RAISE(ABORT, 'boom'); END`);
  const realError = console.error;
  console.error = () => {}; // the 500 is expected: keep the test output readable
  try {
    const res = await producer.request('POST', '/api/work-orders', orderForm({}, imageFile(IMAGE_BYTES.png, 'image/png', 'a.png')));
    assert.equal(res.status, 500);
  } finally {
    console.error = realError;
    getDb().exec('DROP TRIGGER fail_insert');
  }
  assert.equal(uploadedFiles().length, filesBefore);
});

test('the marketplace lists open orders with the viewer\'s own bid', async () => {
  const order = await postOrder(producer, { cropType: 'Maize' });
  await postBid(bidder, order.id, 21000, 'Ready');

  const res = await bidder.request('GET', '/api/work-orders?tab=open');
  assert.equal(res.status, 200);
  const { orders } = (await res.json()) as { orders: WorkOrderForBidder[] };
  const mine = orders.find((o) => o.id === order.id)!;
  assert.equal(mine.myBid!.amountInr, 21000);
  assert.equal(mine.myBid!.status, 'pending');
  assert.ok(orders.every((o) => o.status === 'open'));

  await assertError(await new Client(app.base).request('GET', '/api/work-orders'), 401);
  await assertError(await bidder.request('GET', '/api/work-orders?tab=archived'), 400);
});

test('a producer\'s own list is split into open and archived, with counts', async () => {
  const { client: p } = await registerUser(app.base, { role: 'producer' });
  const open = await postOrder(p);
  const cancelled = await postOrder(p);
  const assigned = await postOrder(p);
  await p.request('POST', `/api/work-orders/${cancelled.id}/cancel`);
  await acceptBid(p, assigned.id, await postBid(bidder, assigned.id, 5000));

  const get = async (tab: string) => (await (await p.request('GET', `/api/work-orders/mine?tab=${tab}`)).json()) as MyOrdersResponse;
  const openTab = await get('open');
  const archivedTab = await get('archived');
  assert.deepEqual(openTab.orders.map((o) => o.id), [open.id]);
  assert.deepEqual(archivedTab.orders.map((o) => o.id), [cancelled.id]);
  assert.deepEqual(openTab.counts, { open: 1, activeContracts: 1, archived: 1 });

  await assertError(await bidder.request('GET', '/api/work-orders/mine'), 403);
});

test('order detail: owner, any bidder while open, afterwards only bidders who bid', async () => {
  const order = await postOrder(producer);
  const { client: outsider } = await registerUser(app.base, { role: 'bidder' });
  const bidId = await postBid(bidder, order.id, 9000);
  const get = (c: Client) => c.request('GET', `/api/work-orders/${order.id}`);

  const asOwner = (await (await get(producer)).json()).order;
  assert.equal(asOwner.viewer, 'owner');
  assert.equal(asOwner.bidCount, 1);
  const asOutsider = (await (await get(outsider)).json()).order;
  assert.equal(asOutsider.viewer, 'bidder');
  assert.equal(asOutsider.myBid, null);
  await assertError(await get(otherProducer), 403, 'FORBIDDEN');

  await acceptBid(producer, order.id, bidId);
  assert.equal((await get(producer)).status, 200);
  assert.equal((await get(bidder)).status, 200);
  await assertError(await get(outsider), 403, 'FORBIDDEN');

  await assertError(await producer.request('GET', '/api/work-orders/does-not-exist'), 404, 'ORDER_NOT_FOUND');
});

test('cancel: owner only, open only, and pending bids are rejected', async () => {
  const order = await postOrder(producer);
  const bidId = await postBid(bidder, order.id, 12000);
  const cancel = (c: Client) => c.request('POST', `/api/work-orders/${order.id}/cancel`);

  await assertError(await cancel(bidder), 403, 'FORBIDDEN');
  await assertError(await cancel(otherProducer), 403, 'FORBIDDEN');
  assert.equal(statusOf('work_orders', order.id), 'open');

  const res = await cancel(producer);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).order.status, 'cancelled');
  assert.equal(statusOf('bids', bidId), 'rejected');

  await assertError(await cancel(producer), 409, 'ORDER_NOT_OPEN');
});
