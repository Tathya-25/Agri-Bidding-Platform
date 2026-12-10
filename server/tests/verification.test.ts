import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { getDb } from '../db/connection.ts';
import type {
  AiRanking,
  ContractDetail,
  MeResponse,
  MyBidsResponse,
  MyOrdersResponse,
  NotificationsResponse,
  UserReputation,
  VerificationOutcome,
} from '../../shared/types.ts';
import {
  assertError,
  Client,
  countRows,
  postBid,
  postOrder,
  registerUser,
  startJob,
  startTestApp,
  statusOf,
  submitProof,
  verify,
  verifyBody,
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
  contractor = (await registerUser(app.base, { role: 'bidder', displayName: 'Chand' })).client;
  otherProducer = (await registerUser(app.base, { role: 'producer' })).client;
  otherBidder = (await registerUser(app.base, { role: 'bidder' })).client;
});
after(() => app.close());

const postVerify = (client: Client, contractId: string, body: unknown) => client.request('POST', `/api/contracts/${contractId}/verify`, body);
const getJson = async <T>(client: Client, url: string) => (await (await client.request('GET', url)).json()) as T;
const detail = async (client: Client, contractId: string) =>
  (await getJson<{ contract: ContractDetail }>(client, `/api/contracts/${contractId}`)).contract;
const reviewsFor = (contractId: string) => countRows('SELECT COUNT(*) AS n FROM reviews WHERE contract_id = ?', contractId);
const verdictNotices = (contractId: string) =>
  countRows(`SELECT COUNT(*) AS n FROM notifications WHERE type = 'verified' AND link = ?`, `/contracts/${contractId}`);

/** Nothing about the verdict has been saved. */
function assertUntouched(contractId: string, orderId: string, status: string): void {
  assert.equal(statusOf('contracts', contractId), status);
  assert.equal(statusOf('work_orders', orderId), 'assigned');
  assert.equal(reviewsFor(contractId), 0);
  assert.equal(verdictNotices(contractId), 0);
}

const LABELS: Record<VerificationOutcome, string> = { done: 'Done', half_done: 'Half Done', not_done: 'Not Done' };

for (const [outcome, rating] of [['done', 5], ['half_done', 3], ['not_done', 1]] as const) {
  test(`proof submitted, then verified as ${LABELS[outcome]}`, async () => {
    const { contractId, orderId } = await startJob(producer, contractor, { title: `Job for ${outcome}` });
    await submitProof(contractor, contractId);

    const verified = await verify(producer, contractId, { outcome, rating, review: '  Fair work.  ', expectedStatus: 'submitted_for_review' });
    assert.deepEqual([verified.status, verified.verificationOutcome, verified.rating], ['verified', outcome, rating]);
    assert.equal(verified.review!.body, 'Fair work.');
    assert.ok(verified.verifiedAt! > 0);
    assert.equal(verified.order.status, 'closed');
    assert.equal(statusOf('work_orders', orderId), 'closed');

    // The Contractor sees the same verdict, and is told of it.
    const seen = await detail(contractor, contractId);
    assert.deepEqual([seen.verificationOutcome, seen.review!.rating, seen.review!.body], [outcome, rating, 'Fair work.']);
    assert.equal(seen.submission!.photos.length, 1);
    const [notice] = (await getJson<NotificationsResponse>(contractor, '/api/notifications')).notifications;
    assert.deepEqual([notice.type, notice.link, notice.title], ['verified', `/contracts/${contractId}`, `Work verified: ${LABELS[outcome]}`]);
    assert.equal(verdictNotices(contractId), 1);

    // It moves to both sides' archives, with the contract to open.
    const orders = await getJson<MyOrdersResponse>(producer, '/api/work-orders/mine?tab=archived');
    assert.equal(orders.orders.find((o) => o.id === orderId)!.contractId, contractId);
    const bids = await getJson<MyBidsResponse>(contractor, '/api/bids/mine?tab=archived');
    assert.equal(bids.bids.find((b) => b.order.id === orderId)!.contract!.id, contractId);
    assert.equal((await getJson<MeResponse>(contractor, '/api/auth/me')).activeContractCount, 0);
  });
}

test('no-show: an active contract can be marked Not Done, and nothing else', async () => {
  const { contractId, orderId } = await startJob(producer, contractor);
  for (const outcome of ['done', 'half_done']) {
    await assertError(await postVerify(producer, contractId, verifyBody({ outcome })), 409, 'PROOF_NOT_SUBMITTED');
  }
  assertUntouched(contractId, orderId, 'active');

  const c = await verify(producer, contractId, { outcome: 'not_done', rating: 1, review: 'Never turned up.', expectedStatus: 'active' });
  assert.deepEqual([c.status, c.verificationOutcome, c.submission], ['verified', 'not_done', null]);
  assert.equal(statusOf('work_orders', orderId), 'closed');
  assert.equal(verdictNotices(contractId), 1);
});

test('a no-show verdict is refused if proof arrived while the Producer was writing it', async () => {
  const { contractId, orderId } = await startJob(producer, contractor);
  await submitProof(contractor, contractId);
  const noShow = verifyBody({ outcome: 'not_done', rating: 1, expectedStatus: 'active' });
  await assertError(await postVerify(producer, contractId, noShow), 409, 'CONTRACT_CHANGED');
  assertUntouched(contractId, orderId, 'submitted_for_review');
});

test('only this contract\'s Producer can verify', async () => {
  const { contractId, orderId } = await startJob(producer, contractor);
  const tryAll = async (status: string) => {
    await assertError(await postVerify(new Client(app.base), contractId, verifyBody()), 401, 'UNAUTHENTICATED');
    for (const outsider of [contractor, otherBidder, otherProducer]) {
      for (const outcome of ['done', 'half_done', 'not_done']) {
        await assertError(await postVerify(outsider, contractId, verifyBody({ outcome })), 403, 'FORBIDDEN');
      }
    }
    // The Contractor gets a 403 whatever is sent.
    await assertError(await postVerify(contractor, contractId, {}), 403, 'FORBIDDEN');
    assertUntouched(contractId, orderId, status);
  };
  await tryAll('active');
  await submitProof(contractor, contractId);
  await tryAll('submitted_for_review');
  await assertError(await postVerify(producer, 'nope', verifyBody()), 404, 'CONTRACT_NOT_FOUND');
});

test('a Contractor cannot slip an outcome in with the proof', async () => {
  const { contractId, orderId } = await startJob(producer, contractor);
  const form = new FormData();
  for (const [key, value] of [['outcome', 'done'], ['status', 'verified'], ['verificationOutcome', 'done'], ['rating', '5']]) form.append(key, value);
  form.append('photos', new File([new Uint8Array([0xff, 0xd8, 0xff, ...Array(20).fill(1)])], 'a.jpg', { type: 'image/jpeg' }));
  const c = await submitProof(contractor, contractId, form);
  assert.deepEqual([c.status, c.verificationOutcome, c.rating], ['submitted_for_review', null, null]);
  assertUntouched(contractId, orderId, 'submitted_for_review');
});

test('the rating and review are required and checked', async () => {
  const { contractId, orderId } = await startJob(producer, contractor);
  await submitProof(contractor, contractId);
  const bad = [
    {},
    verifyBody({ outcome: 'maybe' }),
    verifyBody({ outcome: undefined }),
    ...[0, 6, 4.5, '5', null, undefined].map((rating) => verifyBody({ rating })),
    ...['', '   ', undefined, 'x'.repeat(1001)].map((review) => verifyBody({ review })),
    verifyBody({ expectedStatus: 'nope' }),
  ];
  for (const body of bad) await assertError(await postVerify(producer, contractId, body), 400, 'VALIDATION_ERROR');
  assertUntouched(contractId, orderId, 'submitted_for_review');
  await verify(producer, contractId, { review: 'x'.repeat(1000) });
});

test('the verdict is final', async () => {
  const { contractId } = await startJob(producer, contractor);
  await submitProof(contractor, contractId);
  const statuses = (await Promise.all(['done', 'not_done'].map((outcome) => postVerify(producer, contractId, verifyBody({ outcome }))))).map((r) => r.status);
  assert.deepEqual(statuses.sort(), [200, 409], 'two verdicts at once: one wins');

  const before = await detail(producer, contractId);
  for (const outcome of ['done', 'half_done', 'not_done']) {
    await assertError(await postVerify(producer, contractId, verifyBody({ outcome, review: 'Changed my mind' })), 409, 'CONTRACT_VERIFIED');
  }
  assert.deepEqual(await detail(producer, contractId), before);
  assert.equal(reviewsFor(contractId), 1);
  assert.equal(verdictNotices(contractId), 1);
});

test('a failure in the last step undoes the whole verdict', async () => {
  const { contractId, orderId } = await startJob(producer, contractor);
  await submitProof(contractor, contractId);
  const db = getDb();
  db.exec(`CREATE TRIGGER fail_verify BEFORE INSERT ON notifications WHEN NEW.type = 'verified' BEGIN SELECT RAISE(ABORT, 'forced failure'); END`);
  const { error } = console;
  console.error = () => {}; // the 500 below is expected
  try {
    await assertError(await postVerify(producer, contractId, verifyBody()), 500, 'INTERNAL');
  } finally {
    console.error = error;
    db.exec('DROP TRIGGER fail_verify');
  }
  assertUntouched(contractId, orderId, 'submitted_for_review');
  await verify(producer, contractId);
});

test('reputation: for Producers and for oneself, without amounts or contract ids', async () => {
  const { client: worker, me } = await registerUser(app.base, { role: 'bidder', displayName: 'Dev', orgName: 'Dev Agro', phone: '+91 90000 22222' });
  const url = `/api/users/${me.user.id}/reputation`;
  assert.deepEqual(await getJson<UserReputation>(producer, url), {
    user: { id: me.user.id, displayName: 'Dev', orgName: 'Dev Agro' },
    reputation: { done: 0, halfDone: 0, notDone: 0, avgRating: null, reviewCount: 0 },
    recentReviews: [],
  });

  const first = await startJob(producer, worker, { amountInr: 54321 });
  await submitProof(worker, first.contractId);
  await verify(producer, first.contractId, { outcome: 'half_done', rating: 3, review: 'Stopped early.' });
  const second = await startJob(producer, worker, { amountInr: 65432 });
  await verify(producer, second.contractId, { outcome: 'not_done', rating: 1, review: 'Did not come.' });

  const text = await (await otherProducer.request('GET', url)).text();
  const body = JSON.parse(text) as UserReputation;
  assert.deepEqual(body.reputation, { done: 0, halfDone: 1, notDone: 1, avgRating: 2, reviewCount: 2 });
  assert.deepEqual(
    body.recentReviews.map((r) => [r.outcome, r.rating, r.body, r.reviewerName, r.cropType]),
    [['not_done', 1, 'Did not come.', 'Asha', 'Wheat'], ['half_done', 3, 'Stopped early.', 'Asha', 'Wheat']],
  );
  for (const secret of ['54321', '65432', first.contractId, second.contractId, me.user.email, '90000 22222']) {
    assert.ok(!text.includes(secret), `reputation leaks "${secret}"`);
  }

  assert.deepEqual(await getJson<UserReputation>(worker, url), body);
  await assertError(await otherBidder.request('GET', url), 403, 'FORBIDDEN');
  await assertError(await new Client(app.base).request('GET', url), 401, 'UNAUTHENTICATED');
  await assertError(await producer.request('GET', '/api/users/nope/reputation'), 404, 'USER_NOT_FOUND');
  await assertError(await otherBidder.request('GET', '/api/users/nope/reputation'), 403, 'FORBIDDEN');
});

test('the next AI ranking reflects a new verdict and review', async () => {
  const { client: worker, me } = await registerUser(app.base, { role: 'bidder', displayName: 'Ek' });
  const { client: rival } = await registerUser(app.base, { role: 'bidder', displayName: 'Rival' });
  // An open order ranked again and again. The rival is slightly dearer, so the worker leads on price alone.
  const open = await postOrder(producer);
  const workerBid = await postBid(worker, open.id, 20000);
  const rivalBid = await postBid(rival, open.id, 20400);
  const rank = async () => {
    const res = await producer.request('POST', `/api/work-orders/${open.id}/ai-ranking`);
    assert.equal(res.status, 200);
    const { ranking } = (await res.json()) as { ranking: AiRanking };
    return { ranking, worker: ranking.rankedBids.find((b) => b.bidId === workerBid)! };
  };

  const unproven = await rank();
  assert.equal(unproven.ranking.recommendedBidId, workerBid);

  const good = await startJob(producer, worker);
  await submitProof(worker, good.contractId);
  const proofOnly = await rank();
  assert.deepEqual(proofOnly.worker.breakdown, unproven.worker.breakdown, 'proof alone earns nothing');

  await verify(producer, good.contractId, { outcome: 'done', rating: 5 });
  const praised = await rank();
  for (const part of ['completion', 'rating', 'experience'] as const) {
    assert.ok(praised.worker.breakdown[part] > unproven.worker.breakdown[part], `${part} went up`);
  }
  assert.equal(praised.worker.breakdown.price, unproven.worker.breakdown.price);
  assert.ok(praised.worker.reasons.some((r) => /Done/.test(r.text)), JSON.stringify(praised.worker.reasons));

  for (let i = 0; i < 2; i++) {
    const missed = await startJob(producer, worker);
    await verify(producer, missed.contractId, { outcome: 'not_done', rating: 1, review: 'No-show.' });
  }
  const criticised = await rank();
  assert.ok(criticised.worker.score < unproven.worker.score);
  assert.equal(criticised.ranking.recommendedBidId, rivalBid, 'two no-shows cost the worker the top spot');

  const { reputation } = await getJson<UserReputation>(producer, `/api/users/${me.user.id}/reputation`);
  assert.deepEqual([reputation.done, reputation.notDone, reputation.reviewCount], [1, 2, 3]);
});
