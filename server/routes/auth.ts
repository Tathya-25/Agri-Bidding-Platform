import crypto from 'node:crypto';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { config } from '../config.ts';
import { getDb, runInImmediateTransaction } from '../db/connection.ts';
import { DEMO_EMAIL_DOMAIN, DEMO_PASSWORD } from '../db/demo.ts';
import { clearSessionCookie, requireAuth, setSessionCookie } from '../middleware/auth.ts';
import { ApiError, asyncHandler } from '../middleware/errors.ts';
import {
  activeContractCount,
  checkCredentials,
  createSession,
  deleteSession,
  hashPassword,
  toPublicUser,
  type UserRow,
} from '../services/auth.ts';
import { assertCurrentTermsVersion, recordAcceptance } from '../services/legal.ts';
import { CURRENT_TERMS_VERSIONS } from '../../shared/legal.ts';
import type { DemoAccount, MeResponse } from '../../shared/types.ts';

const email = z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address.').max(254));
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : null));

const RegisterSchema = z.object({
  email,
  // bcrypt only uses the first 72 bytes; cap length so nothing is silently ignored.
  password: z.string().min(8, 'Password must be at least 8 characters.').max(72, 'Password must be at most 72 characters.'),
  role: z.enum(['producer', 'bidder']),
  displayName: z.string().trim().min(1, 'Name is required.').max(80),
  orgName: optionalText(120),
  phone: optionalText(20),
  termsVersion: z.string().min(1),
  acceptTerms: z.literal(true, { error: 'You must accept the Terms & Conditions.' }),
});

const LoginSchema = z.object({
  email: z.string().trim().toLowerCase().min(1).max(254),
  password: z.string().min(1).max(200),
});

function meResponse(user: UserRow): MeResponse {
  return {
    user: toPublicUser(user),
    activeContractCount: activeContractCount(getDb(), user.id),
    termsVersions: CURRENT_TERMS_VERSIONS,
  };
}

function clientInfo(req: Request) {
  return { ip: req.ip ?? null, userAgent: req.get('user-agent') ?? null };
}

export interface AuthRouterOptions {
  demoMode: boolean;
}

export function createAuthRouter({ demoMode }: AuthRouterOptions) {
  const router = Router();

  router.post('/register', asyncHandler(async (req, res) => {
    const body = RegisterSchema.parse(req.body);
    const policyKey = assertCurrentTermsVersion(body.role, body.termsVersion);
    const passwordHash = await hashPassword(body.password);
    const db = getDb();
    const now = Date.now();
    const { ip, userAgent } = clientInfo(req);

    // User, Terms acceptance and session are created together or not at all.
    const { user, token } = runInImmediateTransaction(db, () => {
      const taken = db.prepare('SELECT 1 FROM users WHERE email = ?').get(body.email);
      if (taken) throw new ApiError(409, 'EMAIL_TAKEN', 'An account with this email already exists.');

      const id = crypto.randomUUID();
      db.prepare(
        `INSERT INTO users (id, email, password_hash, role, display_name, org_name, phone, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(id, body.email, passwordHash, body.role, body.displayName, body.orgName, body.phone, now);

      recordAcceptance(db, {
        userId: id,
        policyKey,
        policyVersion: body.termsVersion,
        context: 'registration',
        ip,
        userAgent,
        now,
      });

      const session = createSession(db, id, config.sessionTtlMs, now);
      const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as unknown as UserRow;
      return { user: row, token: session.token };
    });

    setSessionCookie(res, token);
    res.status(201).json(meResponse(user));
  }));

  router.post('/login', asyncHandler(async (req, res) => {
    const body = LoginSchema.parse(req.body);
    const db = getDb();
    const user = await checkCredentials(db, body.email, body.password);
    if (!user) throw new ApiError(401, 'INVALID_CREDENTIALS', 'Incorrect email or password.');

    // Replace any session this browser already had.
    if (req.sessionTokenHash) deleteSession(db, req.sessionTokenHash);
    const { token } = createSession(db, user.id, config.sessionTtlMs);
    setSessionCookie(res, token);
    res.json(meResponse(user));
  }));

  // Idempotent: signing out without a session is not an error.
  router.post('/logout', (req, res) => {
    if (req.sessionTokenHash) deleteSession(getDb(), req.sessionTokenHash);
    clearSessionCookie(res);
    res.status(204).end();
  });

  router.get('/me', requireAuth, (req, res) => {
    res.json(meResponse(req.user!));
  });

  // Only exists in DEMO_MODE; lists the seeded accounts so the login page can offer one-click demo logins.
  router.get('/demo-accounts', (_req, res) => {
    if (!demoMode) throw new ApiError(404, 'NOT_FOUND', 'Demo mode is disabled.');
    const rows = getDb()
      .prepare(`SELECT email, role, display_name, org_name FROM users WHERE email LIKE ? ORDER BY role DESC, email`)
      .all(`%@${DEMO_EMAIL_DOMAIN}`) as Pick<UserRow, 'email' | 'role' | 'display_name' | 'org_name'>[];
    const accounts: DemoAccount[] = rows.map((r) => ({
      email: r.email,
      password: DEMO_PASSWORD,
      role: r.role,
      displayName: r.display_name,
      orgName: r.org_name,
    }));
    res.json({ accounts });
  });

  return router;
}
