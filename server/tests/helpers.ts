// Shared test harness (not a *.test.ts file, so the runner does not execute it).

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../app.ts';
import { closeDb, getDb, initDb } from '../db/connection.ts';
import { migrate } from '../db/migrate.ts';
import { SESSION_COOKIE } from '../middleware/auth.ts';
import { CURRENT_TERMS_VERSIONS } from '../../shared/legal.ts';
import type { MeResponse, RegisterRequest, WorkOrderForOwner } from '../../shared/types.ts';

export const HOUR = 60 * 60 * 1000;
export const DAY = 24 * HOUR;

export interface TestApp {
  base: string;
  uploadsDir: string;
  close: () => void;
}

/** In-memory database, temp uploads folder and a server on a free port. One per test file. */
export function startTestApp(): TestApp {
  migrate(initDb(':memory:'));
  const uploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agribids-test-'));
  const server = createApp({ demoMode: false, uploadsDir }).listen(0);
  return {
    base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    uploadsDir,
    close: () => {
      server.close();
      closeDb();
      fs.rmSync(uploadsDir, { recursive: true, force: true });
    },
  };
}

/** Minimal browser stand-in: keeps the session cookie between requests and sends the CSRF header. */
export class Client {
  cookie = '';
  lastSetCookie: string[] = [];
  private readonly base: string;

  constructor(base: string) {
    this.base = base;
  }

  async request(method: string, urlPath: string, body?: unknown, opts: { csrf?: boolean } = {}) {
    const headers: Record<string, string> = {};
    if (opts.csrf !== false) headers['X-Requested-With'] = 'agribids';
    if (this.cookie) headers.Cookie = this.cookie;
    let payload: BodyInit | undefined;
    if (body instanceof FormData) {
      payload = body; // fetch sets the multipart Content-Type and boundary itself
    } else if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const res = await fetch(this.base + urlPath, { method, headers, body: payload });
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

export function registrationBody(overrides: Partial<RegisterRequest> & Record<string, unknown> = {}) {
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

/** Registers a new account and returns its signed-in client. */
export async function registerUser(base: string, overrides: Partial<RegisterRequest> = {}) {
  const client = new Client(base);
  const body = registrationBody(overrides);
  const res = await client.request('POST', '/api/auth/register', body);
  assert.equal(res.status, 201, await res.clone().text());
  return { client, body, me: (await res.json()) as MeResponse };
}

/** Asserts an error response's status and code. */
export async function assertError(res: Response, status: number, code?: string): Promise<void> {
  const text = await res.text();
  assert.equal(res.status, status, text);
  if (code) assert.equal(JSON.parse(text).error.code, code);
}

/** A valid "post work order" multipart form. An override of `undefined` drops the field. */
export function orderForm(overrides: Record<string, string | number | undefined> = {}, image?: File): FormData {
  const now = Date.now();
  const fields = {
    cropType: 'Wheat',
    areaAcres: 10,
    village: 'Jagraon',
    district: 'Ludhiana',
    state: 'Punjab',
    locationNote: 'Near the canal bridge',
    harvestWindowStart: now + 5 * DAY,
    harvestWindowEnd: now + 8 * DAY,
    biddingClosesAt: now + 2 * DAY,
    termsVersion: CURRENT_TERMS_VERSIONS.producer_terms,
    ...overrides,
  };
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) if (value !== undefined) form.append(key, String(value));
  if (image) form.append('image', image);
  return form;
}

export async function postOrder(
  producer: Client,
  overrides: Record<string, string | number | undefined> = {},
  image?: File,
): Promise<WorkOrderForOwner> {
  const res = await producer.request('POST', '/api/work-orders', orderForm(overrides, image));
  assert.equal(res.status, 201, await res.clone().text());
  return (await res.json()).order;
}

export function bidBody(amountInr: number, overrides: Record<string, unknown> = {}) {
  return { amountInr, termsVersion: CURRENT_TERMS_VERSIONS.bidder_terms, ...overrides };
}

export async function postBid(bidder: Client, orderId: string, amountInr: number, note?: string): Promise<string> {
  const res = await bidder.request('POST', `/api/work-orders/${orderId}/bids`, bidBody(amountInr, { note }));
  assert.equal(res.status, 201, await res.clone().text());
  return (await res.json()).bid.id;
}

/** Moves an order's deadline into the past, as if time had gone by. */
export function makeOverdue(orderId: string): void {
  getDb().prepare('UPDATE work_orders SET bidding_closes_at = ? WHERE id = ?').run(Date.now() - 1000, orderId);
}

/** Stands in for Slice 3's accept: marks the bid accepted, the order assigned, and creates the contract. */
export function acceptBidDirectly(orderId: string, bidId: string, status: 'active' | 'verified' = 'active'): string {
  const db = getDb();
  const id = crypto.randomUUID();
  const now = Date.now();
  db.prepare(`UPDATE bids SET status = 'accepted', decided_at = ? WHERE id = ?`).run(now, bidId);
  db.prepare(`UPDATE bids SET status = 'rejected', decided_at = ? WHERE work_order_id = ? AND id <> ?`).run(now, orderId, bidId);
  db.prepare(`UPDATE work_orders SET status = ? WHERE id = ?`).run(status === 'verified' ? 'closed' : 'assigned', orderId);
  db.prepare(
    `INSERT INTO contracts (id, work_order_id, bid_id, producer_id, contractor_id, agreed_amount_inr, status,
                            verification_outcome, created_at, verified_at)
     SELECT ?, w.id, b.id, w.producer_id, b.bidder_id, b.amount_inr, ?, ?, ?, ?
       FROM bids b JOIN work_orders w ON w.id = b.work_order_id WHERE b.id = ?`,
  ).run(id, status, status === 'verified' ? 'done' : null, now, status === 'verified' ? now : null, bidId);
  return id;
}

/** Status of one row, straight from the database. */
export function statusOf(table: 'work_orders' | 'bids', id: string): string {
  return (getDb().prepare(`SELECT status FROM ${table} WHERE id = ?`).get(id) as { status: string }).status;
}

export const countRows = (sql: string, ...params: string[]): number =>
  Number((getDb().prepare(sql).get(...params) as { n: number }).n);

// ---- Image files (only the leading bytes matter to the server) ----

const pad = (head: number[] | Buffer) => Buffer.concat([Buffer.from(head), Buffer.alloc(64, 1)]);

export const IMAGE_BYTES = {
  jpeg: pad([0xff, 0xd8, 0xff, 0xe0]),
  png: pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  webp: pad(Buffer.from('RIFF\x40\x00\x00\x00WEBPVP8 ', 'latin1')),
  svg: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
};

export function imageFile(bytes: Buffer, mime: string, name: string): File {
  return new File([new Uint8Array(bytes)], name, { type: mime });
}
