import type { RequestHandler } from 'express';
import { ApiError } from './errors.ts';

export const CSRF_HEADER = 'x-requested-with';
export const CSRF_HEADER_VALUE = 'agribids';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF defence on top of SameSite=Lax cookies: every state-changing API call
 * must carry `X-Requested-With: agribids`. A cross-site HTML form cannot set
 * custom headers, and a cross-site fetch with one would need a CORS preflight,
 * which this server never approves. Applies to login/register too (login CSRF).
 */
export const requireCsrfHeader: RequestHandler = (req, _res, next) => {
  if (SAFE_METHODS.has(req.method)) return next();
  if (req.get(CSRF_HEADER) !== CSRF_HEADER_VALUE) {
    return next(new ApiError(403, 'CSRF_HEADER_MISSING', 'Request rejected: missing X-Requested-With header.'));
  }
  next();
};
