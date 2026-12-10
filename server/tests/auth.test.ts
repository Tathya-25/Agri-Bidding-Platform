import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { closeDb, getDb, initDb } from '../db/connection.ts';
import { migrate } from '../db/migrate.ts';
import { createApp } from '../app.ts';
import { requireRole } from '../middleware/auth.ts';
import { SESSION_COOKIE } from '../middleware/auth.ts';
import { CURRENT_TERMS_VERSIONS } from '../../shared/legal.ts';
import type { MeResponse, RegisterRequest } from '../../shared/types.ts';

let server: Server;
let base = '';

before(() => {
  migrate(initDb(':memory:'));
  const app = createApp({
    demoMode: false,
    extraApiRoutes: (api) => {
      // Stand-in for producer-only routes (real ones arrive in Slice 2); runs through the full API pipeline.
      api.get('/_probe/producer', requireRole('producer'), (req, res) => res.json({ ok: true, userId: req.user!.id }));
      api.post('/_probe/producer', requireRole('producer'), (_req, res) => res.json({ ok: true }));
    },
  });
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.close();
  closeDb();
});

/** Minimal browser stand-in: keeps the session cookie between requests and sends the CSRF header. */
class Client {
  cookie = '';
  lastSetCookie: string[] = [];

  async request(method: string, path: string, body?: unknown, opts: { csrf?: boolean } = {}) {
    const headers: Record<string, string> = {};
    if (opts.csrf !== false) headers['X-Requested-With'] = 'agribids';
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (this.cookie) headers.Cookie = this.cookie;
    const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    this.lastSetCookie = res.headers.getSetCookie();
    for (const sc of this.lastSetCookie) {
      const [pair] = sc.split(';');
      const [name, value] = [pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1)];
      if (name !== SESSION_COOKIE) continue;
      this.cookie = value ? `${name}=${value}` : '';
    }
    return res;
  }

  get token() {
    return this.cookie.slice(SESSION_COOKIE.length + 1);
  }
}

function registration(overrides: Partial<RegisterRequest> & Record<string, unknown> = {}) {
  const role = (overrides.role as RegisterRequest['role']) ?? 'producer';
  return {
    email: `user-${crypto.randomUUID().slice(0, 8)}@example.in`,
    password: 'correct-horse',
    role,
    displayName: 'Test User',
    orgName: 'Test Farm',
    termsVersion: CURRENT_TERMS_VERSIONS[role === 'producer' ? 'producer_terms' : 'bidder_terms'],
    acceptTerms: true,
    ...overrides,
  };
}

async function registered(overrides: Partial<RegisterRequest> = {}) {
  const client = new Client();
  const body = registration(overrides);
  const res = await client.request('POST', '/api/auth/register', body);
  assert.equal(res.status, 201, await res.clone().text());
  return { client, body, me: (await res.json()) as MeResponse };
}

test('register creates the user, a session cookie and a registration legal acceptance', async () => {
  const client = new Client();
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
  const client = new Client();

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
  const dup = await new Client().request('POST', '/api/auth/register', registration({ email: body.email.toUpperCase() }));
  assert.equal(dup.status, 409);
  assert.equal((await dup.json()).error.code, 'EMAIL_TAKEN');
});

test('mutating requests without X-Requested-With are rejected (CSRF)', async () => {
  const { client, body } = await registered();
  const anon = new Client();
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

  const client = new Client();
  const ok = await client.request('POST', '/api/auth/login', { email: body.email.toUpperCase(), password: body.password });
  assert.equal(ok.status, 200);
  assert.equal(((await ok.json()) as MeResponse).user.email, body.email);
  assert.ok(client.token);
  assert.equal((await client.request('GET', '/api/auth/me')).status, 200);

  const wrongPw = await new Client().request('POST', '/api/auth/login', { email: body.email, password: 'nope-nope-nope' });
  const unknown = await new Client().request('POST', '/api/auth/login', { email: 'ghost@example.in', password: body.password });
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
  const replay = new Client();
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
  const client = new Client();
  client.cookie = `${SESSION_COOKIE}=${crypto.randomBytes(32).toString('base64url')}`;
  assert.equal((await client.request('GET', '/api/auth/me')).status, 401);
});

test('RBAC: a bidder gets 403 on a producer-only route; producer 200; anonymous 401', async () => {
  const { client: bidder } = await registered({ role: 'bidder' });
  const { client: producer, me: producerMe } = await registered({ role: 'producer' });

  const denied = await bidder.request('GET', '/api/_probe/producer');
  assert.equal(denied.status, 403);
  assert.equal((await denied.json()).error.code, 'FORBIDDEN');

  // A crafted mutating request (correct CSRF header, extra "role" in the body) is still refused.
  const crafted = await bidder.request('POST', '/api/_probe/producer', { role: 'producer' });
  assert.equal(crafted.status, 403);

  const allowed = await producer.request('GET', '/api/_probe/producer');
  assert.equal(allowed.status, 200);
  assert.equal((await allowed.json()).userId, producerMe.user.id);

  const anon = await new Client().request('GET', '/api/_probe/producer');
  assert.equal(anon.status, 401);
});

test('GET /api/legal/:policyKey serves the current versioned terms; unknown keys 404', async () => {
  for (const key of ['producer_terms', 'bidder_terms'] as const) {
    const res = await fetch(`${base}/api/legal/${key}`);
    assert.equal(res.status, 200);
    const policy = await res.json();
    assert.equal(policy.key, key);
    assert.equal(policy.version, CURRENT_TERMS_VERSIONS[key]);
    const text = JSON.stringify(policy).toLowerCase();
    for (const phrase of ['intermediary', 'weather', 'directly', 'mediation', 'liability']) {
      assert.ok(text.includes(phrase), `${key} mentions "${phrase}"`);
    }
  }
  const missing = await fetch(`${base}/api/legal/nope`);
  assert.equal(missing.status, 404);
  assert.equal((await missing.json()).error.code, 'POLICY_NOT_FOUND');
});

test('demo accounts endpoint exists only in DEMO_MODE', async () => {
  const off = await fetch(`${base}/api/auth/demo-accounts`);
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
