import type { CookieOptions, RequestHandler, Response } from 'express';
import { config } from '../config.ts';
import { getDb } from '../db/connection.ts';
import { findSession, type UserRow } from '../services/auth.ts';
import { ApiError } from './errors.ts';
import type { UserRole } from '../../shared/types.ts';

export const SESSION_COOKIE = 'agribids_session';

declare global {
  namespace Express {
    interface Request {
      /** Set by loadSession when the request carries a valid, unexpired session cookie. */
      user?: UserRow;
      /** SHA-256 of the current session token (for logout). */
      sessionTokenHash?: string;
    }
  }
}

function cookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    path: '/',
  };
}

export function setSessionCookie(res: Response, token: string): void {
  res.cookie(SESSION_COOKIE, token, { ...cookieOptions(), maxAge: config.sessionTtlMs });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE, cookieOptions());
}

/** Resolves the session cookie to `req.user`. A stale or unknown cookie is cleared, never trusted. */
export const loadSession: RequestHandler = (req, res, next) => {
  const token: unknown = req.cookies?.[SESSION_COOKIE];
  if (typeof token !== 'string' || token.length === 0) return next();
  const session = findSession(getDb(), token);
  if (session) {
    req.user = session.user;
    req.sessionTokenHash = session.tokenHash;
  } else {
    clearSessionCookie(res);
  }
  next();
};

export const requireAuth: RequestHandler = (req, _res, next) => {
  if (!req.user) return next(new ApiError(401, 'UNAUTHENTICATED', 'Please sign in to continue.'));
  next();
};

/** Role gate (server-side only). Includes the requireAuth check, so it can be used on its own. */
export function requireRole(...roles: UserRole[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.user) return next(new ApiError(401, 'UNAUTHENTICATED', 'Please sign in to continue.'));
    if (!roles.includes(req.user.role)) {
      return next(new ApiError(403, 'FORBIDDEN', 'Your account role is not allowed to do this.'));
    }
    next();
  };
}
