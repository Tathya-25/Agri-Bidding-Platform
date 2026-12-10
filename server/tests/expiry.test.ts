import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { Request, Response } from 'express';
import { getDb } from '../db/connection.ts';
import { createExpirySweep, expireOverdueOrders } from '../services/expiry.ts';
import {
  acceptBid,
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
  type TestApp,
} from './helpers.ts';

let app: TestApp;
let producer: Client;
let bidder: Client;
let lateBidder: Client;

before(async () => {
  app = startTestApp();
  producer = (await registerUser(app.base, { role: 'producer' })).client;
  bidder = (await registerUser(app.base, { role: 'bidder' })).client;
  lateBidder = (await registerUser(app.base, { role: 'bidder' })).client;
});
after(() => app.close());

test('an overdue open order and its pending bids expire; everything else is untouched', async () => {
  const overdue = await postOrder(producer);
  const overdueBid = await postBid(bidder, overdue.id, 1000);
  const future = await postOrder(producer);
  const futureBid = await postBid(bidder, future.id, 1000);
  const assigned = await postOrder(producer);
  const acceptedBid = await postBid(bidder, assigned.id, 1000);
  await acceptBid(producer, assigned.id, acceptedBid);
  makeOverdue(overdue.id);
  makeOverdue(assigned.id); // past its deadline, but already assigned

  assert.equal(expireOverdueOrders(getDb()), 1);
  assert.equal(statusOf('work_orders', overdue.id), 'expired');
  assert.equal(statusOf('bids', overdueBid), 'expired');
  assert.equal(statusOf('work_orders', future.id), 'open');
  assert.equal(statusOf('bids', futureBid), 'pending');
  assert.equal(statusOf('work_orders', assigned.id), 'assigned');
  assert.equal(statusOf('bids', acceptedBid), 'accepted');

  assert.equal(expireOverdueOrders(getDb()), 0, 'running it again does nothing');
});

test('a bid exactly at the deadline is already too late', async () => {
  const order = await postOrder(producer);
  expireOverdueOrders(getDb(), order.biddingClosesAt - 1);
  assert.equal(statusOf('work_orders', order.id), 'open');
  expireOverdueOrders(getDb(), order.biddingClosesAt);
  assert.equal(statusOf('work_orders', order.id), 'expired');
});

test('a late bid is a 409, and the expiry it triggers is not rolled back with it', async () => {
  const order = await postOrder(producer);
  const earlierBid = await postBid(bidder, order.id, 1000);
  makeOverdue(order.id);

  await assertError(await lateBidder.request('POST', `/api/work-orders/${order.id}/bids`, bidBody(900)), 409, 'BIDDING_CLOSED');
  assert.equal(statusOf('work_orders', order.id), 'expired');
  assert.equal(statusOf('bids', earlierBid), 'expired');
  assert.equal(countRows('SELECT COUNT(*) AS n FROM bids WHERE work_order_id = ?', order.id), 1);
});

test('lists and detail never show an overdue order as open', async () => {
  const order = await postOrder(producer);
  await postBid(bidder, order.id, 1000);
  // The sweep ran moments ago and is throttled, so each read below must check for itself.
  makeOverdue(order.id);
  const marketplace = await (await lateBidder.request('GET', '/api/work-orders')).json();
  assert.ok(!marketplace.orders.some((o: { id: string }) => o.id === order.id));

  const second = await postOrder(producer);
  await postBid(bidder, second.id, 1000);
  makeOverdue(second.id);
  assert.equal((await (await producer.request('GET', `/api/work-orders/${second.id}`)).json()).order.status, 'expired');

  // Archived for both sides.
  const mine = await (await producer.request('GET', '/api/work-orders/mine?tab=archived')).json();
  const bids = await (await bidder.request('GET', '/api/bids/mine?tab=archived')).json();
  for (const id of [order.id, second.id]) {
    assert.ok(mine.orders.some((o: { id: string }) => o.id === id));
    assert.ok(bids.bids.some((b: { status: string; order: { id: string } }) => b.order.id === id && b.status === 'expired'));
  }

  // An expired order can no longer be cancelled.
  await assertError(await producer.request('POST', `/api/work-orders/${order.id}/cancel`), 409, 'ORDER_NOT_OPEN');
});

test('the sweep middleware is throttled and always lets the request through', async () => {
  let nextCalls = 0;
  const call = (sweep: ReturnType<typeof createExpirySweep>) => sweep({} as Request, {} as Response, () => nextCalls++);

  const throttled = createExpirySweep(60_000);
  const first = await postOrder(producer);
  makeOverdue(first.id);
  call(throttled);
  assert.equal(statusOf('work_orders', first.id), 'expired', 'runs on the first request');

  const second = await postOrder(producer);
  makeOverdue(second.id);
  call(throttled);
  assert.equal(statusOf('work_orders', second.id), 'open', 'throttled within the interval');

  call(createExpirySweep(0));
  assert.equal(statusOf('work_orders', second.id), 'expired', 'runs again once the interval is over');
  assert.equal(nextCalls, 3);
});
