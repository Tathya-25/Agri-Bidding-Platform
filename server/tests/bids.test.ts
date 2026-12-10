import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { getDb } from '../db/connection.ts';
import { DEMO_PASSWORD } from '../db/demo.ts';
import { seedDemoData } from '../db/seed.ts';
import { hashPassword } from '../services/auth.ts';
import type { BidForOwner, MyBidsResponse, MyBidsTab } from '../../shared/types.ts';
import {
  acceptBid,
  assertError,
  bidBody,
  Client,
  countRows,
  postBid,
  postOrder,
  registerUser,
  startTestApp,
  submitProof,
  verify,
  type TestApp,
} from './helpers.ts';

let app: TestApp;
let producer: Client;
let bidderA: Client;
let bidderAId: string;
let bidderB: Client;

before(async () => {
  app = startTestApp();
  producer = (await registerUser(app.base, { role: 'producer' })).client;
  const a = await registerUser(app.base, { role: 'bidder', displayName: 'Secretive Anand', orgName: 'Anand Combines' });
  [bidderA, bidderAId] = [a.client, a.me.user.id];
  bidderB = (await registerUser(app.base, { role: 'bidder', displayName: 'Bidder B' })).client;
});
after(() => app.close());

test('RBAC: only a bidder can place a bid', async () => {
  const order = await postOrder(producer);
  const url = `/api/work-orders/${order.id}/bids`;
  await assertError(await producer.request('POST', url, bidBody(1000)), 403, 'FORBIDDEN');
  await assertError(await new Client(app.base).request('POST', url, bidBody(1000)), 401, 'UNAUTHENTICATED');
  assert.equal(countRows('SELECT COUNT(*) AS n FROM bids WHERE work_order_id = ?', order.id), 0);
});

test('placing a bid saves it and records the Terms acceptance for that bid', async () => {
  const order = await postOrder(producer);
  const bidId = await postBid(bidderA, order.id, 25000, 'Two operators');
  const acceptances = getDb()
    .prepare(`SELECT policy_key, policy_version FROM legal_acceptances WHERE context = 'place_bid' AND subject_id = ?`)
    .all(bidId) as { policy_key: string; policy_version: string }[];
  assert.equal(acceptances.length, 1);
  assert.equal(acceptances[0].policy_key, 'bidder_terms');
  assert.equal(acceptances[0].policy_version, 'v1');
});

test('a second bid on the same order is a 409 and changes nothing', async () => {
  const order = await postOrder(producer);
  await postBid(bidderA, order.id, 25000);
  await assertError(await bidderA.request('POST', `/api/work-orders/${order.id}/bids`, bidBody(19000)), 409, 'DUPLICATE_BID');

  const rows = getDb().prepare('SELECT amount_inr FROM bids WHERE work_order_id = ?').all(order.id) as { amount_inr: number }[];
  assert.deepEqual(rows.map((r) => r.amount_inr), [25000]);
  // The refused attempt recorded no Terms acceptance either.
  assert.equal(
    countRows(`SELECT COUNT(*) AS n FROM legal_acceptances WHERE context = 'place_bid'
                AND subject_id IN (SELECT id FROM bids WHERE work_order_id = ?)`, order.id),
    1,
  );
});

test('invalid bids are refused', async () => {
  const order = await postOrder(producer);
  const url = `/api/work-orders/${order.id}/bids`;
  for (const amount of [0, -5, 10.5, 100_000_001, '5000', null]) {
    await assertError(await bidderA.request('POST', url, bidBody(amount as number)), 400, 'VALIDATION_ERROR');
  }
  await assertError(await bidderA.request('POST', url, bidBody(5000, { termsVersion: 'v0' })), 400, 'TERMS_VERSION_MISMATCH');
  await assertError(await bidderA.request('POST', url, { amountInr: 5000 }), 400, 'VALIDATION_ERROR');
  await assertError(await bidderA.request('POST', '/api/work-orders/nope/bids', bidBody(5000)), 404, 'ORDER_NOT_FOUND');
  assert.equal(countRows('SELECT COUNT(*) AS n FROM bids WHERE work_order_id = ?', order.id), 0);
});

test('bids on assigned or cancelled orders are a 409', async () => {
  const assigned = await postOrder(producer);
  await acceptBid(producer, assigned.id, await postBid(bidderA, assigned.id, 5000));
  await assertError(await bidderB.request('POST', `/api/work-orders/${assigned.id}/bids`, bidBody(4000)), 409, 'ORDER_NOT_OPEN');

  const cancelled = await postOrder(producer);
  await producer.request('POST', `/api/work-orders/${cancelled.id}/cancel`);
  await assertError(await bidderB.request('POST', `/api/work-orders/${cancelled.id}/bids`, bidBody(4000)), 409, 'ORDER_NOT_OPEN');
});

test('sealed bids: bidder B never sees bidder A\'s bid through any endpoint', async () => {
  const order = await postOrder(producer);
  const bidId = await postBid(bidderA, order.id, 73519, 'confidential-note-xyz');

  /** Anything that would reveal that A bid, or how much. */
  const secrets = ['73519', 'confidential-note-xyz', bidId, 'Secretive Anand', 'Anand Combines', 'bidCount', 'bid_count'];

  const probe = async (when: string) => {
    const endpoints = [
      '/api/work-orders?tab=open',
      '/api/work-orders/mine',
      `/api/work-orders/${order.id}`,
      `/api/work-orders/${order.id}/bids`,
      '/api/bids/mine?tab=submitted',
      '/api/bids/mine?tab=approved',
      '/api/bids/mine?tab=archived',
      '/api/auth/me',
      '/api/contracts?tab=active',
      '/api/contracts?tab=archived',
      '/api/notifications',
      '/api/notifications/unread-count',
    ];
    for (const url of endpoints) {
      const text = await (await bidderB.request('GET', url)).text();
      for (const secret of secrets) assert.ok(!text.includes(secret), `${when}: ${url} leaks "${secret}"`);
    }
    const ranking = await (await bidderB.request('POST', `/api/work-orders/${order.id}/ai-ranking`)).text();
    for (const secret of secrets) assert.ok(!ranking.includes(secret), `${when}: ai-ranking leaks "${secret}"`);
  };

  await probe('before B bids');
  await assertError(await bidderB.request('GET', `/api/work-orders/${order.id}/bids`), 403, 'FORBIDDEN');

  await postBid(bidderB, order.id, 60000);
  await probe('after B bids');

  // The Producer's ranking names every bidder and price; none of it may reach B.
  assert.equal((await producer.request('POST', `/api/work-orders/${order.id}/ai-ranking`)).status, 200);
  await probe('after the Producer ranks the bids');

  const contractId = await acceptBid(producer, order.id, bidId);
  await probe('after A wins');
  // The contract's own endpoints: before the proof, under review, and verified.
  const probeContract = async (when: string, photoId = 'nope') => {
    const url = `/api/contracts/${contractId}`;
    const requests: [method: string, url: string, body?: unknown][] = [
      ['GET', url],
      ['GET', `${url}/comments`],
      ['GET', `${url}/photos/${photoId}`],
      ['GET', `/api/users/${bidderAId}/reputation`],
      ['POST', `${url}/comments`, { body: 'hello' }],
      ['POST', `${url}/submission`],
      ['POST', `${url}/verify`, { outcome: 'done', rating: 5, review: 'mine' }],
    ];
    for (const [method, path, body] of requests) {
      const res = await bidderB.request(method, path, body);
      const text = await res.clone().text();
      for (const secret of secrets) assert.ok(!text.includes(secret), `${when}: ${method} ${path} leaks "${secret}"`);
      await assertError(res, 403, 'FORBIDDEN');
    }
    await probe(when);
  };
  await probeContract('active contract');
  // Even the winner is not told that the Producer had ranked the bids: that ranking holds B's price.
  const winnersView = await (await bidderA.request('GET', `/api/contracts/${contractId}`)).text();
  for (const secret of ['60000', 'Bidder B', 'ecommendation']) assert.ok(!winnersView.includes(secret), `the winner sees "${secret}"`);

  const { submission } = await submitProof(bidderA, contractId);
  await probeContract('proof submitted', submission!.photos[0].id);
  await verify(producer, contractId);
  await probeContract('verified', submission!.photos[0].id);

  // The loser is told, without the winner's name or price.
  const { notifications } = await (await bidderB.request('GET', '/api/notifications')).json();
  assert.ok(notifications.some((n: { type: string; body: string }) => n.type === 'bid_rejected' && n.body.includes(order.title)));
});

test('only the owner reads an order\'s bids, cheapest first, with each bidder\'s reputation', async () => {
  const { client: newcomer } = await registerUser(app.base, { role: 'bidder', displayName: 'Newcomer' });
  const { client: veteran, me } = await registerUser(app.base, { role: 'bidder', displayName: 'Veteran', phone: '+91 90000 11111' });

  // The veteran has one verified job, with a review.
  const past = await postOrder(producer);
  const contractId = await acceptBid(producer, past.id, await postBid(veteran, past.id, 8000));
  await submitProof(veteran, contractId);
  await verify(producer, contractId, { rating: 4 });

  const order = await postOrder(producer);
  await postBid(newcomer, order.id, 9000);
  await postBid(veteran, order.id, 7000);

  const url = `/api/work-orders/${order.id}/bids`;
  const { client: otherProducer } = await registerUser(app.base, { role: 'producer' });
  await assertError(await otherProducer.request('GET', url), 403, 'FORBIDDEN');
  await assertError(await veteran.request('GET', url), 403, 'FORBIDDEN');

  const text = await (await producer.request('GET', url)).text();
  const { bids } = JSON.parse(text) as { bids: BidForOwner[] };
  assert.deepEqual(bids.map((b) => [b.bidder.displayName, b.amountInr]), [['Veteran', 7000], ['Newcomer', 9000]]);
  assert.deepEqual(bids[0].reputation, { done: 1, halfDone: 0, notDone: 0, avgRating: 4, reviewCount: 1 });
  assert.deepEqual(bids[1].reputation, { done: 0, halfDone: 0, notDone: 0, avgRating: null, reviewCount: 0 });
  assert.ok(!text.includes(me.user.email) && !text.includes('90000 11111'), 'no contact details');
});

test('My Bids tabs are wired to the seeded contracts', async () => {
  seedDemoData(getDb(), { uploadsDir: app.uploadsDir, passwordHash: await hashPassword(DEMO_PASSWORD) });

  const login = async (name: string) => {
    const client = new Client(app.base);
    const res = await client.request('POST', '/api/auth/login', { email: `${name}@agribids.demo`, password: DEMO_PASSWORD });
    assert.equal(res.status, 200);
    return async (tab: MyBidsTab) => (await (await client.request('GET', `/api/bids/mine?tab=${tab}`)).json()) as MyBidsResponse;
  };

  const karan = await login('karan');
  const submitted = await karan('submitted');
  const approved = await karan('approved');
  const archived = await karan('archived');

  // Karan: 2 pending, 1 contract under review, 1 verified contract, 2 lost, 1 expired.
  assert.equal(submitted.bids.length, 7);
  assert.deepEqual(submitted.counts, { submitted: 7, approved: 1, archived: 4 });
  assert.deepEqual(approved.bids.map((b) => [b.order.cropType, b.contract!.status, b.contract!.agreedAmountInr]), [
    ['Cotton', 'submitted_for_review', 31000],
  ]);
  assert.deepEqual(archived.bids.map((b) => b.status).sort(), ['accepted', 'expired', 'rejected', 'rejected']);
  const won = archived.bids.find((b) => b.status === 'accepted')!;
  assert.deepEqual([won.contract!.status, won.contract!.verificationOutcome, won.contract!.rating], ['verified', 'done', 5]);
  assert.ok(archived.bids.filter((b) => b.status !== 'accepted').every((b) => b.contract === null));

  const harpreet = await login('harpreet');
  assert.deepEqual((await harpreet('approved')).bids.map((b) => b.contract!.status), ['active']);

  await assertError(await producer.request('GET', '/api/bids/mine'), 401); // the seed wiped this account
});
