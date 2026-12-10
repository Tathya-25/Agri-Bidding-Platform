import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { getDb } from '../db/connection.ts';
import { createApp } from '../app.ts';
import { SESSION_COOKIE } from '../middleware/auth.ts';
import { CURRENT_TERMS_VERSIONS } from '../../shared/legal.ts';
import type { MeResponse, RegisterRequest } from '../../shared/types.ts';
import { Client, registerUser, registrationBody, startTestApp, type TestApp } from './helpers.ts';

let app: TestApp;

before(() => {
  app = startTestApp();
});
after(() => app.close());

const registration = registrationBody;
const registered = (overrides: Partial<RegisterRequest> = {}) => registerUser(app.base, overrides);

test('register creates the user, a session cookie and a registration legal acceptance', async () => {
  const client = new Client(app.base);
  const body = registration({ role: 'bidder', email: '  Mixed.Case@Example.IN ' });
  const res = await client.request('POST', '/api/auth/register', body);
  assert.equal(res.status, 201);

  const me = (await res.json()) as MeResponse;
  assert.equal(me.user.email, 'mixed.case@example.in');
  assert.equal(me.user.role, 'bidder');
  assert.equal(me.activeContractCount, 0);
  assert.deepEqual(me.termsVersions, CURRENT_TERMS_VERSIONS);
  assert.equal('password_hash' in me.user || 'passwordHash' in me.user, false);

  const setCookie = client.lastSetCookie.find((c) => c.startsWith(`${SESSION_COOKIE}=`));
  assert.ok(setCookie, 'session cookie set');
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=Lax/i);
  assert.match(setCookie, /Path=\//);
  assert.doesNotMatch(setCookie, /Secure/i, 'COOKIE_SECURE defaults to false for plain LAN HTTP');

  const db = getDb();
  const user = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(me.user.id) as { password_hash: string };
  assert.notEqual(user.password_hash, body.password);
  assert.match(user.password_hash, /^\$2[aby]\$10\$/);

  const acceptances = db.prepare('SELECT * FROM legal_acceptances WHERE user_id = ?').all(me.user.id) as Record<string, unknown>[];
  assert.equal(acceptances.length, 1);
  assert.equal(acceptances[0].policy_key, 'bidder_terms');
  assert.equal(acceptances[0].policy_version, CURRENT_TERMS_VERSIONS.bidder_terms);
  assert.equal(acceptances[0].context, 'registration');
  assert.equal(acceptances[0].subject_id, null);
  assert.ok(acceptances[0].ip);

  // The cookie works: /me returns the same user.
  const meRes = await client.request('GET', '/api/auth/me');
  assert.equal(meRes.status, 200);
  assert.equal(((await meRes.json()) as MeResponse).user.id, me.user.id);
});

test('producer registration records producer_terms', async () => {
  const { me } = await registered({ role: 'producer' });
  const row = getDb().prepare('SELECT policy_key FROM legal_acceptances WHERE user_id = ?').get(me.user.id) as { policy_key: string };
  assert.equal(row.policy_key, 'producer_terms');
});

test('register rejects stale terms, missing acceptance, bad input and duplicate emails without creating users', async () => {
  const db = getDb();
  const countUsers = () => Number((db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n);
  const before = countUsers();
  const client = new Client(app.base);

  const stale = await client.request('POST', '/api/auth/register', registration({ termsVersion: 'v0' }));
  assert.equal(stale.status, 400);
  assert.equal((await stale.json()).error.code, 'TERMS_VERSION_MISMATCH');

  const notAccepted = await client.request('POST', '/api/auth/register', registration({ acceptTerms: false as unknown as true }));
  assert.equal(notAccepted.status, 400);
  assert.equal((await notAccepted.json()).error.code, 'VALIDATION_ERROR');

  const shortPw = await client.request('POST', '/api/auth/register', registration({ password: 'short' }));
  assert.equal(shortPw.status, 400);

  const badRole = await client.request('POST', '/api/auth/register', registration({ role: 'admin' as never }));
  assert.equal(badRole.status, 400);

  assert.equal(countUsers(), before);
  assert.equal(client.cookie, '', 'no session issued on failure');

  const { body } = await registered();
  const dup = await new Client(app.base).request('POST', '/api/auth/register', registration({ email: body.email.toUpperCase() }));
  assert.equal(dup.status, 409);
  assert.equal((await dup.json()).error.code, 'EMAIL_TAKEN');
});

test('mutating requests without X-Requested-With are rejected (CSRF)', async () => {
  const { client, body } = await registered();
  const anon = new Client(app.base);
  for (const [path, payload] of [
    ['/api/auth/register', registration()],
    ['/api/auth/login', { email: body.email, password: body.password }],
  ] as const) {
    const res = await anon.request('POST', path, payload, { csrf: false });
    assert.equal(res.status, 403, path);
    assert.equal((await res.json()).error.code, 'CSRF_HEADER_MISSING');
  }
  const logout = await client.request('POST', '/api/auth/logout', undefined, { csrf: false });
  assert.equal(logout.status, 403);
  // still signed in
  assert.equal((await client.request('GET', '/api/auth/me')).status, 200);
});

test('login: correct credentials issue a session; wrong password and unknown email look identical', async () => {
  const { body } = await registered({ role: 'bidder' });

  const client = new Client(app.base);
  const ok = await client.request('POST', '/api/auth/login', { email: body.email.toUpperCase(), password: body.password });
  assert.equal(ok.status, 200);
  assert.equal(((await ok.json()) as MeResponse).user.email, body.email);
  assert.ok(client.token);
  assert.equal((await client.request('GET', '/api/auth/me')).status, 200);

  const wrongPw = await new Client(app.base).request('POST', '/api/auth/login', { email: body.email, password: 'nope-nope-nope' });
  const unknown = await new Client(app.base).request('POST', '/api/auth/login', { email: 'ghost@example.in', password: body.password });
  assert.equal(wrongPw.status, 401);
  assert.equal(unknown.status, 401);
  const [a, b] = [await wrongPw.json(), await unknown.json()];
  assert.deepEqual(a, b);
  assert.equal(a.error.code, 'INVALID_CREDENTIALS');
});

test('session token is stored only as its SHA-256 hash', async () => {
  const { client, me } = await registered();
  const rows = getDb().prepare('SELECT token_hash FROM sessions WHERE user_id = ?').all(me.user.id) as { token_hash: string }[];
  assert.equal(rows.length, 1);
  assert.notEqual(rows[0].token_hash, client.token);
  assert.equal(rows[0].token_hash, crypto.createHash('sha256').update(client.token).digest('hex'));
});

test('logout deletes the session server-side and clears the cookie', async () => {
  const { client, me } = await registered();
  const stolenToken = client.cookie;

  const res = await client.request('POST', '/api/auth/logout');
  assert.equal(res.status, 204);
  assert.ok(client.lastSetCookie.some((c) => c.startsWith(`${SESSION_COOKIE}=;`)), 'cookie cleared');
  assert.equal(client.cookie, '');

  const n = getDb().prepare('SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?').get(me.user.id) as { n: number };
  assert.equal(Number(n.n), 0);

  // Replaying the old cookie no longer works: the session is revoked, not just forgotten by the browser.
  const replay = new Client(app.base);
  replay.cookie = stolenToken;
  const meRes = await replay.request('GET', '/api/auth/me');
  assert.equal(meRes.status, 401);
  assert.equal((await meRes.json()).error.code, 'UNAUTHENTICATED');

  // Logging out again is harmless.
  assert.equal((await client.request('POST', '/api/auth/logout')).status, 204);
});

test('expired sessions are rejected, deleted and their cookie cleared', async () => {
  const { client, me } = await registered();
  const db = getDb();
  db.prepare('UPDATE sessions SET expires_at = ? WHERE user_id = ?').run(Date.now() - 1, me.user.id);

  const res = await client.request('GET', '/api/auth/me');
  assert.equal(res.status, 401);
  assert.ok(client.lastSetCookie.some((c) => c.startsWith(`${SESSION_COOKIE}=;`)), 'stale cookie cleared');
  const n = db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?').get(me.user.id) as { n: number };
  assert.equal(Number(n.n), 0);
});

test('a forged cookie is not a session', async () => {
  const client = new Client(app.base);
  client.cookie = `${SESSION_COOKIE}=${crypto.randomBytes(32).toString('base64url')}`;
  assert.equal((await client.request('GET', '/api/auth/me')).status, 401);
});

test('GET /api/legal/:policyKey serves the current versioned terms; unknown keys 404', async () => {
  for (const key of ['producer_terms', 'bidder_terms'] as const) {
    const res = await fetch(`${app.base}/api/legal/${key}`);
    assert.equal(res.status, 200);
    const policy = await res.json();
    assert.equal(policy.key, key);
    assert.equal(policy.version, CURRENT_TERMS_VERSIONS[key]);
    const text = JSON.stringify(policy).toLowerCase();
    for (const phrase of ['intermediary', 'weather', 'directly', 'mediation', 'liability']) {
      assert.ok(text.includes(phrase), `${key} mentions "${phrase}"`);
    }
  }
  const missing = await fetch(`${app.base}/api/legal/nope`);
  assert.equal(missing.status, 404);
  assert.equal((await missing.json()).error.code, 'POLICY_NOT_FOUND');
});

test('demo accounts endpoint exists only in DEMO_MODE', async () => {
  const off = await fetch(`${app.base}/api/auth/demo-accounts`);
  assert.equal(off.status, 404);

  const demoServer = createApp({ demoMode: true }).listen(0);
  try {
    const port = (demoServer.address() as AddressInfo).port;
    const on = await fetch(`http://127.0.0.1:${port}/api/auth/demo-accounts`);
    assert.equal(on.status, 200);
    assert.ok(Array.isArray((await on.json()).accounts));
  } finally {
    demoServer.close();
  }
});
