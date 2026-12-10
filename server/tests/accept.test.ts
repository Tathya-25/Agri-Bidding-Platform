import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { getDb } from '../db/connection.ts';
import { findUserById } from '../services/auth.ts';
import { acceptBid as acceptBidService } from '../services/contracts.ts';
import { CURRENT_TERMS_VERSIONS } from '../../shared/legal.ts';
import type { ContractsResponse, ContractSummary, MeResponse, MyBidsResponse, MyOrdersResponse } from '../../shared/types.ts';
import {
  acceptBid,
  acceptBody,
  assertError,
  bidBody,
  Client,
  countRows,
  makeOverdue,
  postBid,
  postOrder,
  registerUser,
  startTestApp,
  statusOf,
  submitProof,
  verify,
  type TestApp,
} from './helpers.ts';

let app: TestApp;
let producer: Client;
let producerId: string;
let otherProducer: Client;
let bidderA: Client;
let bidderAId: string;
let bidderB: Client;
let bidderBId: string;

before(async () => {
  app = startTestApp();
  const p = await registerUser(app.base, { role: 'producer', displayName: 'Asha Farmer' });
  [producer, producerId] = [p.client, p.me.user.id];
  otherProducer = (await registerUser(app.base, { role: 'producer' })).client;
  const a = await registerUser(app.base, { role: 'bidder', displayName: 'Bidder A', orgName: 'A Harvesters' });
  [bidderA, bidderAId] = [a.client, a.me.user.id];
  const b = await registerUser(app.base, { role: 'bidder', displayName: 'Bidder B' });
  [bidderB, bidderBId] = [b.client, b.me.user.id];
});
after(() => app.close());

const accept = (client: Client, orderId: string, body: unknown) => client.request('POST', `/api/work-orders/${orderId}/accept`, body);
const getJson = async <T>(client: Client, url: string) => (await (await client.request('GET', url)).json()) as T;
const contractsFor = (orderId: string) => countRows('SELECT COUNT(*) AS n FROM contracts WHERE work_order_id = ?', orderId);
const pendingOnClosedOrders = () =>
  countRows(`SELECT COUNT(*) AS n FROM bids b JOIN work_orders w ON w.id = b.work_order_id WHERE b.status = 'pending' AND w.status <> 'open'`);
const notificationsAbout = (userId: string, type: string, title: string) =>
  countRows(`SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND type = ? AND body LIKE '%' || ? || '%'`, userId, type, title);

/** An open order with a pending bid from each of A and B. */
async function orderWithTwoBids(title?: string) {
  const order = await postOrder(producer, { title });
  return { order, bidA: await postBid(bidderA, order.id, 25000), bidB: await postBid(bidderB, order.id, 27000) };
}

test('accepting a bid writes the contract, both decisions, the Terms acceptance and the notifications', async () => {
  const { order, bidA, bidB } = await orderWithTwoBids('Happy path job');
  const res = await accept(producer, order.id, acceptBody(bidA));
  assert.equal(res.status, 201);
  const { contract } = (await res.json()) as { contract: ContractSummary };

  assert.equal(contract.status, 'active');
  assert.equal(contract.agreedAmountInr, 25000);
  assert.deepEqual(contract.contractor, { id: bidderAId, displayName: 'Bidder A', orgName: 'A Harvesters' });
  assert.equal(contract.order.id, order.id);
  assert.equal(contract.order.status, 'assigned');

  assert.equal(statusOf('bids', bidA), 'accepted');
  assert.equal(statusOf('bids', bidB), 'rejected');
  assert.equal(countRows('SELECT COUNT(*) AS n FROM bids WHERE work_order_id = ? AND decided_at IS NULL', order.id), 0);

  const row = getDb().prepare('SELECT * FROM contracts WHERE work_order_id = ?').get(order.id) as Record<string, unknown>;
  assert.deepEqual(
    [row.id, row.bid_id, row.producer_id, row.contractor_id, row.agreed_amount_inr, row.ai_recommendation_id],
    [contract.id, bidA, producerId, bidderAId, 25000, null],
  );

  const acceptances = getDb()
    .prepare(`SELECT user_id, policy_key, policy_version FROM legal_acceptances WHERE context = 'accept_bid' AND subject_id = ?`)
    .all(bidA) as Record<string, string>[];
  assert.deepEqual(acceptances.map((a) => ({ ...a })), [
    { user_id: producerId, policy_key: 'producer_terms', policy_version: CURRENT_TERMS_VERSIONS.producer_terms },
  ]);

  assert.equal(notificationsAbout(bidderAId, 'bid_accepted', 'Happy path job'), 1);
  assert.equal(notificationsAbout(bidderBId, 'bid_rejected', 'Happy path job'), 1);
  assert.equal(notificationsAbout(bidderAId, 'bid_rejected', 'Happy path job'), 0);
});

test('only the order\'s own Producer can accept, with the current Terms and a bid from that order', async () => {
  const { order, bidA } = await orderWithTwoBids();
  const { bidA: bidOnOtherOrder } = await orderWithTwoBids();

  await assertError(await accept(new Client(app.base), order.id, acceptBody(bidA)), 401, 'UNAUTHENTICATED');
  await assertError(await accept(bidderA, order.id, acceptBody(bidA)), 403, 'FORBIDDEN');
  await assertError(await accept(otherProducer, order.id, acceptBody(bidA)), 403, 'FORBIDDEN');
  await assertError(await accept(producer, 'nope', acceptBody(bidA)), 404, 'ORDER_NOT_FOUND');
  await assertError(await accept(producer, order.id, acceptBody(bidA, { termsVersion: 'v0' })), 400, 'TERMS_VERSION_MISMATCH');
  await assertError(await accept(producer, order.id, acceptBody(bidA, { termsVersion: undefined })), 400, 'VALIDATION_ERROR');
  await assertError(await accept(producer, order.id, {}), 400, 'VALIDATION_ERROR');
  await assertError(await accept(producer, order.id, acceptBody('nope')), 409, 'BID_NOT_ACCEPTABLE');
  await assertError(await accept(producer, order.id, acceptBody(bidOnOtherOrder)), 409, 'BID_NOT_ACCEPTABLE');

  assert.equal(statusOf('work_orders', order.id), 'open');
  assert.equal(statusOf('bids', bidA), 'pending');
  assert.equal(statusOf('bids', bidOnOtherOrder), 'pending');
  assert.equal(contractsFor(order.id), 0);
  assert.equal(countRows(`SELECT COUNT(*) AS n FROM legal_acceptances WHERE context = 'accept_bid' AND subject_id = ?`, bidA), 0);
});

test('a second accept is a 409 and changes nothing', async () => {
  const { order, bidA, bidB } = await orderWithTwoBids();
  await acceptBid(producer, order.id, bidA);
  await assertError(await accept(producer, order.id, acceptBody(bidB)), 409, 'ORDER_NOT_OPEN');
  await assertError(await accept(producer, order.id, acceptBody(bidA)), 409, 'ORDER_NOT_OPEN');
  assert.equal(contractsFor(order.id), 1);
  assert.deepEqual([statusOf('bids', bidA), statusOf('bids', bidB)], ['accepted', 'rejected']);

  const cancelled = await orderWithTwoBids();
  await producer.request('POST', `/api/work-orders/${cancelled.order.id}/cancel`);
  await assertError(await accept(producer, cancelled.order.id, acceptBody(cancelled.bidA)), 409, 'ORDER_NOT_OPEN');
  assert.equal(contractsFor(cancelled.order.id), 0);
});

test('two accepts at the same moment: exactly one wins', async () => {
  const { order, bidA, bidB } = await orderWithTwoBids();
  const statuses = (await Promise.all([bidA, bidB].map((id) => accept(producer, order.id, acceptBody(id))))).map((r) => r.status);
  assert.deepEqual(statuses.sort(), [201, 409]);
  assert.equal(contractsFor(order.id), 1);
  assert.deepEqual([statusOf('bids', bidA), statusOf('bids', bidB)].sort(), ['accepted', 'rejected']);
});

test('a bid racing an accept never stays pending on an assigned order', async () => {
  for (let i = 0; i < 10; i++) {
    const order = await postOrder(producer);
    const bidA = await postBid(bidderA, order.id, 25000);
    const doAccept = () => accept(producer, order.id, acceptBody(bidA));
    const doBid = () => bidderB.request('POST', `/api/work-orders/${order.id}/bids`, bidBody(20000));
    // Alternate which request is sent first.
    const [acceptRes, bidRes] =
      i % 2 === 0 ? await Promise.all([doAccept(), doBid()]) : (await Promise.all([doBid(), doAccept()])).reverse();

    assert.equal(acceptRes.status, 201);
    if (bidRes.status === 201) assert.equal(statusOf('bids', (await bidRes.json()).bid.id), 'rejected');
    else await assertError(bidRes, 409, 'ORDER_NOT_OPEN');
    assert.equal(pendingOnClosedOrders(), 0);
  }
});

test('accepting on an overdue order is a 409, and the expiry it triggers is kept', async () => {
  const { order, bidA, bidB } = await orderWithTwoBids();
  makeOverdue(order.id);
  await assertError(await accept(producer, order.id, acceptBody(bidA)), 409, 'BIDDING_CLOSED');
  assert.equal(statusOf('work_orders', order.id), 'expired');
  assert.deepEqual([statusOf('bids', bidA), statusOf('bids', bidB)], ['expired', 'expired']);
  assert.equal(contractsFor(order.id), 0);
  // Still the same answer once it is stored as expired.
  await assertError(await accept(producer, order.id, acceptBody(bidA)), 409, 'BIDDING_CLOSED');
});

test('a failure in the last step undoes every earlier one', async () => {
  const { order, bidA, bidB } = await orderWithTwoBids('Doomed job');
  const db = getDb();
  // The losers' notifications are the last rows written.
  db.exec(`CREATE TRIGGER fail_accept BEFORE INSERT ON notifications WHEN NEW.type = 'bid_rejected' BEGIN SELECT RAISE(ABORT, 'forced failure'); END`);
  try {
    assert.throws(
      () =>
        acceptBidService(
          db,
          { orderId: order.id, bidId: bidA, termsVersion: CURRENT_TERMS_VERSIONS.producer_terms },
          findUserById(db, producerId)!,
          { ip: null, userAgent: null },
        ),
      /forced failure/,
    );
  } finally {
    db.exec('DROP TRIGGER fail_accept');
  }
  assert.equal(statusOf('work_orders', order.id), 'open');
  assert.deepEqual([statusOf('bids', bidA), statusOf('bids', bidB)], ['pending', 'pending']);
  assert.equal(contractsFor(order.id), 0);
  assert.equal(countRows(`SELECT COUNT(*) AS n FROM legal_acceptances WHERE context = 'accept_bid' AND subject_id = ?`, bidA), 0);
  assert.equal(notificationsAbout(bidderAId, 'bid_accepted', 'Doomed job'), 0);

  // And the order can still be accepted afterwards.
  await acceptBid(producer, order.id, bidA);
});

test('the winner becomes a Contractor on that job and can still bid on others', async () => {
  const { client: winner, me } = await registerUser(app.base, { role: 'bidder' });
  assert.equal(me.activeContractCount, 0);
  const orderA = await postOrder(producer);
  const orderB = await postOrder(producer);
  await acceptBid(producer, orderA.id, await postBid(winner, orderA.id, 10000));

  const after = await getJson<MeResponse>(winner, '/api/auth/me');
  assert.equal(after.activeContractCount, 1);
  assert.equal(after.user.role, 'bidder', 'the account role never changes');
  const approved = await getJson<MyBidsResponse>(winner, '/api/bids/mine?tab=approved');
  assert.deepEqual(approved.bids.map((b) => [b.order.id, b.contract!.status]), [[orderA.id, 'active']]);

  const bidB = await postBid(winner, orderB.id, 12000);
  assert.equal(statusOf('bids', bidB), 'pending');
});

test('contracts are listed for, and readable by, their two parties only', async () => {
  const { client: p } = await registerUser(app.base, { role: 'producer' });
  const { client: c } = await registerUser(app.base, { role: 'bidder' });
  const order = await postOrder(p);
  const contractId = await acceptBid(p, order.id, await postBid(c, order.id, 15000));
  const list = (client: Client, tab: string) => getJson<ContractsResponse>(client, `/api/contracts?tab=${tab}`);

  for (const party of [p, c]) {
    const { contracts, counts } = await list(party, 'active');
    assert.deepEqual(contracts.map((x) => x.id), [contractId]);
    assert.deepEqual(counts, { active: 1, archived: 0 });
    assert.equal((await getJson<{ contract: ContractSummary }>(party, `/api/contracts/${contractId}`)).contract.agreedAmountInr, 15000);
  }
  for (const outsider of [otherProducer, bidderB]) {
    await assertError(await outsider.request('GET', `/api/contracts/${contractId}`), 403, 'FORBIDDEN');
    assert.ok(!(await list(outsider, 'active')).contracts.some((x) => x.id === contractId));
  }
  await assertError(await new Client(app.base).request('GET', '/api/contracts'), 401);
  await assertError(await p.request('GET', '/api/contracts/nope'), 404, 'CONTRACT_NOT_FOUND');
  await assertError(await p.request('GET', '/api/contracts?tab=nope'), 400);

  // An active contract's order is in neither of the Producer's order tabs.
  assert.deepEqual((await getJson<MyOrdersResponse>(p, '/api/work-orders/mine?tab=archived')).orders, []);

  await submitProof(c, contractId);
  assert.deepEqual((await list(p, 'active')).contracts.map((x) => x.status), ['submitted_for_review']);
  await verify(p, contractId);
  assert.deepEqual((await list(p, 'active')).contracts, []);
  const archived = await list(c, 'archived');
  assert.deepEqual(archived.contracts.map((x) => [x.id, x.verificationOutcome]), [[contractId, 'done']]);
  assert.deepEqual(archived.counts, { active: 0, archived: 1 });
  assert.equal((await getJson<MeResponse>(c, '/api/auth/me')).activeContractCount, 0);
});
