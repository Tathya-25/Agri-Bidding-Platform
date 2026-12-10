import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { ContractComment, NotificationsResponse } from '../../shared/types.ts';
import {
  assertError,
  Client,
  countRows,
  registerUser,
  startJob,
  startTestApp,
  submitProof,
  verify,
  type TestApp,
} from './helpers.ts';

let app: TestApp;
let producer: Client;
let contractor: Client;

before(async () => {
  app = startTestApp();
  producer = (await registerUser(app.base, { role: 'producer', displayName: 'Asha' })).client;
  contractor = (await registerUser(app.base, { role: 'bidder', displayName: 'Chand' })).client;
});
after(() => app.close());

const url = (contractId: string) => `/api/contracts/${contractId}/comments`;
const list = async (client: Client, contractId: string) =>
  (await (await client.request('GET', url(contractId))).json()).comments as ContractComment[];
const post = async (client: Client, contractId: string, body: string): Promise<ContractComment> => {
  const res = await client.request('POST', url(contractId), { body });
  assert.equal(res.status, 201, await res.clone().text());
  return (await res.json()).comment;
};
const comments = async (client: Client) =>
  ((await (await client.request('GET', '/api/notifications')).json()) as NotificationsResponse).notifications.filter((n) => n.type === 'comment');
const countComments = (contractId: string) => countRows('SELECT COUNT(*) AS n FROM comments WHERE contract_id = ?', contractId);

test('both parties talk, oldest first, and each is told of the other\'s comments', async () => {
  const { contractId } = await startJob(producer, contractor, { title: 'Talkative job' });
  assert.deepEqual(await list(producer, contractId), []);

  const first = await post(producer, contractId, '  When will you start?  ');
  assert.deepEqual([first.body, first.authorName, first.authorParty, first.isMine], ['When will you start?', 'Asha', 'producer', true]);
  await post(contractor, contractId, 'On Monday.');

  const summary = (cs: ContractComment[]) => cs.map((c) => [c.authorName, c.authorParty, c.isMine, c.body]);
  assert.deepEqual(summary(await list(producer, contractId)), [
    ['Asha', 'producer', true, 'When will you start?'],
    ['Chand', 'contractor', false, 'On Monday.'],
  ]);
  assert.deepEqual(summary(await list(contractor, contractId)).map(([, , isMine]) => isMine), [false, true]);

  for (const [client, body] of [[contractor, 'Asha commented on Talkative job.'], [producer, 'Chand commented on Talkative job.']] as const) {
    const received = await comments(client);
    assert.deepEqual(received.map((n) => [n.body, n.link]), [[body, `/contracts/${contractId}`]]);
  }
});

test('comments stay open in every status, after the verdict too', async () => {
  const { contractId } = await startJob(producer, contractor);
  const told = { producer: (await comments(producer)).length, contractor: (await comments(contractor)).length };
  await post(contractor, contractId, 'active');
  await submitProof(contractor, contractId);
  await post(producer, contractId, 'under review');
  await verify(producer, contractId, { outcome: 'half_done', rating: 3 });
  await post(contractor, contractId, 'after the verdict');
  await post(producer, contractId, 'and a reply');

  assert.deepEqual((await list(producer, contractId)).map((c) => c.body), ['active', 'under review', 'after the verdict', 'and a reply']);
  assert.equal((await comments(producer)).length, told.producer + 2);
  assert.equal((await comments(contractor)).length, told.contractor + 2);

  // A no-show contract too, which never had any proof.
  const noShow = await startJob(producer, contractor);
  await verify(producer, noShow.contractId, { outcome: 'not_done', rating: 1 });
  await post(contractor, noShow.contractId, 'My machine broke down.');
});

test('nobody else can read or write them', async () => {
  const { contractId } = await startJob(producer, contractor);
  await post(producer, contractId, 'private');
  for (const role of ['producer', 'bidder'] as const) {
    const { client } = await registerUser(app.base, { role });
    await assertError(await client.request('GET', url(contractId)), 403, 'FORBIDDEN');
    await assertError(await client.request('POST', url(contractId), { body: 'let me in' }), 403, 'FORBIDDEN');
  }
  const anonymous = new Client(app.base);
  await assertError(await anonymous.request('GET', url(contractId)), 401, 'UNAUTHENTICATED');
  await assertError(await anonymous.request('POST', url(contractId), { body: 'hi' }), 401, 'UNAUTHENTICATED');
  await assertError(await producer.request('POST', url(contractId), { body: 'hi' }, { csrf: false }), 403);
  await assertError(await producer.request('GET', url('nope')), 404, 'CONTRACT_NOT_FOUND');
  await assertError(await producer.request('POST', url('nope'), { body: 'hi' }), 404, 'CONTRACT_NOT_FOUND');
  assert.equal(countComments(contractId), 1);
});

test('a comment is 1 to 2000 characters', async () => {
  const { contractId } = await startJob(producer, contractor);
  for (const body of ['', '   \n ', 'x'.repeat(2001), 42, null, undefined]) {
    await assertError(await producer.request('POST', url(contractId), { body }), 400, 'VALIDATION_ERROR');
  }
  assert.equal(countComments(contractId), 0);
  await post(producer, contractId, 'x'.repeat(2000));
  // Counted the same way by the server and the database, whatever the script.
  await post(producer, contractId, 'फ़सल 🌾 तैयार है\n<b>not markup</b>');
  assert.equal((await list(contractor, contractId))[1].body, 'फ़सल 🌾 तैयार है\n<b>not markup</b>');
});
