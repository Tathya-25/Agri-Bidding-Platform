import crypto from 'node:crypto';
import type { Db } from '../db/connection.ts';
import { ApiError } from '../middleware/errors.ts';
import { CURRENT_TERMS_VERSIONS, policyKeyForRole } from '../../shared/legal.ts';
import type { LegalContext, PolicyKey, UserRole } from '../../shared/types.ts';

/**
 * The client must echo the version of the Terms it displayed. If the server's
 * current version differs (text changed while the page was open), the user has
 * not accepted the current wording, so the action is refused.
 */
export function assertCurrentTermsVersion(role: UserRole, termsVersion: string): PolicyKey {
  const policyKey = policyKeyForRole(role);
  const current = CURRENT_TERMS_VERSIONS[policyKey];
  if (termsVersion !== current) {
    throw new ApiError(
      400,
      'TERMS_VERSION_MISMATCH',
      `The Terms have been updated (current version ${current}). Please review and accept them again.`,
    );
  }
  return policyKey;
}

export interface AcceptanceInput {
  userId: string;
  policyKey: PolicyKey;
  policyVersion: string;
  context: LegalContext;
  subjectId?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  now?: number;
}

/** Inserts a legal_acceptances row. Call inside the same transaction as the action it covers. */
export function recordAcceptance(db: Db, input: AcceptanceInput): string {
  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO legal_acceptances
       (id, user_id, policy_key, policy_version, context, subject_id, accepted_at, ip, user_agent)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.userId,
    input.policyKey,
    input.policyVersion,
    input.context,
    input.subjectId ?? null,
    input.now ?? Date.now(),
    input.ip ?? null,
    input.userAgent ? input.userAgent.slice(0, 500) : null,
  );
  return id;
}
