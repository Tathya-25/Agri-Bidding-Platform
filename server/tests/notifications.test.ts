import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { getDb } from '../db/connection.ts';
import { expireOverdueOrders } from '../services/expiry.ts';
import type { NotificationsResponse } from '../../shared/types.ts';
import {
  acceptBid,
  assertError,
  bidBody,
  Client,
  makeOverdue,
  postBid,
  postOrder,
  registerUser,
  startTestApp,
  type TestApp,
} from './helpers.ts';

let app: TestApp;
before(() => {
  app = startTestApp();
});
after(() => app.close());

/** Fresh accounts per test, so nobody has notifications from an earlier one. */
async function cast() {
  const [producer, a, b] = await Promise.all([
    registerUser(app.base, { role: 'producer', displayName: 'Asha' }),
    registerUser(app.base, { role: 'bidder', displayName: 'Anand' }),
    registerUser(app.base, { role: 'bidder', displayName: 'Bela' }),
  ]);
  return { producer: producer.client, a: a.client, b: b.client };
}

const inbox = async (client: Client) => (await (await client.request('GET', '/api/notifications')).json()) as NotificationsResponse;
const summary = async (client: Client) => (await inbox(client)).notifications.map((n) => [n.type, n.link]);

test('placing a bid notifies the Producer, and only them', async () => {
  const { producer, a, b } = await cast();
  const order = await postOrder(producer, { title: 'Wheat by the canal' });
  await postBid(a, order.id, 25000);

  const { notifications, unreadCount } = await inbox(producer);
  assert.equal(unreadCount, 1);
  assert.equal(notifications.length, 1);
  const [n] = notifications;
  assert.deepEqual([n.type, n.link, n.isRead], ['bid_placed', `/producer/orders/${order.id}`, false]);
  assert.equal(n.body, 'Anand placed a bid on Wheat by the canal.');
  assert.deepEqual(await summary(a), []);
  assert.deepEqual(await summary(b), []);

  // A refused bid notifies nobody.
  await assertError(await a.request('POST', `/api/work-orders/${order.id}/bids`, bidBody(1)), 409, 'DUPLICATE_BID');
  assert.equal((await inbox(producer)).unreadCount, 1);
});

test('accepting a bid notifies the winner and the losers, newest first', async () => {
  const { producer, a, b } = await cast();
  const order = await postOrder(producer);
  const bidA = await postBid(a, order.id, 25000);
  await postBid(b, order.id, 26000);
  const contractId = await acceptBid(producer, order.id, bidA);

  assert.deepEqual(await summary(a), [['bid_accepted', `/contracts/${contractId}`]]);
  assert.match((await inbox(a)).notifications[0].title, /you are now the Contractor/);
  assert.deepEqual(await summary(b), [['bid_rejected', '/my-bids?tab=archived']]);
  assert.deepEqual(
    (await inbox(producer)).notifications.map((n) => n.body),
    [`Bela placed a bid on ${order.title}.`, `Anand placed a bid on ${order.title}.`],
  );
});

test('cancelling an order notifies its bidders', async () => {
  const { producer, a, b } = await cast();
  const order = await postOrder(producer);
  await postBid(a, order.id, 25000);
  await producer.request('POST', `/api/work-orders/${order.id}/cancel`);
  assert.deepEqual(await summary(a), [['order_cancelled', '/my-bids?tab=archived']]);
  assert.deepEqual(await summary(b), []);

  await assertError(await producer.request('POST', `/api/work-orders/${order.id}/cancel`), 409);
  assert.equal((await inbox(a)).unreadCount, 1, 'a refused second cancel notifies nobody');
});

test('expiry notifies the Producer and the bidders, once', async () => {
  const { producer, a, b } = await cast();
  const order = await postOrder(producer);
  await postBid(a, order.id, 25000);
  const withoutBids = await postOrder(producer);
  makeOverdue(order.id);
  makeOverdue(withoutBids.id);
  expireOverdueOrders(getDb());
  expireOverdueOrders(getDb());

  assert.deepEqual(await summary(a), [['bid_expired', '/my-bids?tab=archived']]);
  assert.deepEqual(await summary(b), []);
  const expired = (await summary(producer)).filter(([type]) => type === 'order_expired').map(([, link]) => link);
  assert.deepEqual(expired.sort(), [`/producer/orders/${order.id}`, `/producer/orders/${withoutBids.id}`].sort());
});

test('reading: one, all, and never someone else\'s', async () => {
  const { producer, a, b } = await cast();
  for (let i = 0; i < 3; i++) await postBid(a, (await postOrder(producer)).id, 25000);
  const unread = async (client: Client) => (await (await client.request('GET', '/api/notifications/unread-count')).json()).unreadCount;
  const { notifications } = await inbox(producer);
  assert.equal(notifications.length, 3);
  const url = `/api/notifications/${notifications[0].id}/read`;

  // Another user gets the same 404 as for an id that does not exist, and nothing changes.
  await assertError(await b.request('POST', url), 404, 'NOTIFICATION_NOT_FOUND');
  await assertError(await b.request('POST', '/api/notifications/nope/read'), 404, 'NOTIFICATION_NOT_FOUND');
  await b.request('POST', '/api/notifications/read-all');
  assert.equal(await unread(producer), 3);

  const read = await producer.request('POST', url);
  assert.deepEqual([read.status, await read.json()], [200, { unreadCount: 2 }]);
  assert.equal((await producer.request('POST', url)).status, 200, 'reading it again is fine');
  assert.equal(await unread(producer), 2);
  assert.deepEqual((await inbox(producer)).notifications.map((n) => n.isRead), [true, false, false]);

  assert.deepEqual(await (await producer.request('POST', '/api/notifications/read-all')).json(), { unreadCount: 0 });
  assert.ok((await inbox(producer)).notifications.every((n) => n.isRead));
});

test('notifications need a session, and the CSRF header to change anything', async () => {
  const anonymous = new Client(app.base);
  await assertError(await anonymous.request('GET', '/api/notifications'), 401);
  await assertError(await anonymous.request('GET', '/api/notifications/unread-count'), 401);
  await assertError(await anonymous.request('POST', '/api/notifications/read-all'), 401);
  const { a } = await cast();
  await assertError(await a.request('POST', '/api/notifications/read-all', undefined, { csrf: false }), 403);
});
