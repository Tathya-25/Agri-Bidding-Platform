import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { Db } from '../db/connection.ts';
import type { PublicUser, UserRole } from '../../shared/types.ts';

/** bcrypt cost 10: ~100 ms per hash in pure JS on a moderate laptop. */
const BCRYPT_ROUNDS = 10;

/** A real bcrypt hash of a random string, compared against for unknown emails so login timing doesn't reveal which emails exist. */
const DUMMY_HASH = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), BCRYPT_ROUNDS);

export interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  role: UserRole;
  display_name: string;
  org_name: string | null;
  phone: string | null;
  created_at: number;
}

export function toPublicUser(row: UserRow): PublicUser {
  return {
    id: row.id,
    email: row.email,
    role: row.role,
    displayName: row.display_name,
    orgName: row.org_name,
    phone: row.phone,
    createdAt: row.created_at,
  };
}

export function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

export function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

/** Always does one bcrypt comparison, whether or not the user exists. */
export async function checkCredentials(db: Db, email: string, password: string): Promise<UserRow | null> {
  const row = db.prepare('SELECT * FROM users WHERE email = ?').get(email) as unknown as UserRow | undefined;
  const ok = await verifyPassword(password, row?.password_hash ?? DUMMY_HASH);
  return row && ok ? row : null;
}

export function findUserById(db: Db, id: string): UserRow | null {
  return (db.prepare('SELECT * FROM users WHERE id = ?').get(id) as unknown as UserRow | undefined) ?? null;
}

// ---- Sessions: opaque random token in the cookie, only its SHA-256 stored ----

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

/** Creates a session row and returns the raw token (sent once, in the cookie). */
export function createSession(db: Db, userId: string, ttlMs: number, now = Date.now()): { token: string; expiresAt: number } {
  const token = crypto.randomBytes(32).toString('base64url');
  const expiresAt = now + ttlMs;
  db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(
    hashToken(token),
    userId,
    now,
    expiresAt,
  );
  return { token, expiresAt };
}

/** Returns the session's user, or null if the token is unknown or expired (expired rows are deleted). */
export function findSession(db: Db, token: string, now = Date.now()): { user: UserRow; tokenHash: string } | null {
  const tokenHash = hashToken(token);
  const row = db
    .prepare(
      `SELECT s.expires_at AS session_expires_at, u.*
         FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = ?`,
    )
    .get(tokenHash) as unknown as (UserRow & { session_expires_at: number }) | undefined;
  if (!row) return null;
  if (row.session_expires_at <= now) {
    deleteSession(db, tokenHash);
    return null;
  }
  const { session_expires_at: _ignored, ...user } = row;
  return { user, tokenHash };
}

export function deleteSession(db: Db, tokenHash: string): void {
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
}

export function deleteUserSessions(db: Db, userId: string): number {
  return Number(db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId).changes);
}

export function purgeExpiredSessions(db: Db, now = Date.now()): number {
  return Number(db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now).changes);
}

/** Contracts where the user is the Contractor and the work is not yet verified. */
export function activeContractCount(db: Db, userId: string): number {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS n FROM contracts
        WHERE contractor_id = ? AND status IN ('active', 'submitted_for_review')`,
    )
    .get(userId) as { n: number };
  return Number(row.n);
}
