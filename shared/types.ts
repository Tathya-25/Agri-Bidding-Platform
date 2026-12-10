// Types shared by the server (`server/`) and the React client (`src/`, imported as `@/shared/types`).
// Status unions mirror the CHECK constraints in server/db/migrations/001_init.sql.

export type UserRole = 'producer' | 'bidder';

export type WorkOrderStatus = 'open' | 'assigned' | 'closed' | 'expired' | 'cancelled';
export type BidStatus = 'pending' | 'accepted' | 'rejected' | 'expired';
export type ContractStatus = 'active' | 'submitted_for_review' | 'verified';
export type VerificationOutcome = 'done' | 'half_done' | 'not_done';

export type PolicyKey = 'producer_terms' | 'bidder_terms';
export type LegalContext = 'registration' | 'post_order' | 'place_bid' | 'accept_bid';

export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown };
}

export interface HealthResponse {
  status: 'ok' | 'degraded';
  db: 'ok' | 'error';
  schemaVersion: number | null;
  uptimeSec: number;
  time: number;
}

// ---- Auth (Slice 1) ----

/** A user as the API exposes it: never includes the password hash. */
export interface PublicUser {
  id: string;
  email: string;
  role: UserRole;
  displayName: string;
  orgName: string | null;
  phone: string | null;
  createdAt: number;
}

export type TermsVersions = Record<PolicyKey, string>;

export interface MeResponse {
  user: PublicUser;
  /** Contracts where this user is the Contractor and work is not yet verified. */
  activeContractCount: number;
  termsVersions: TermsVersions;
}

export interface RegisterRequest {
  email: string;
  password: string;
  role: UserRole;
  displayName: string;
  orgName?: string;
  phone?: string;
  /** Version of the role's Terms the user was shown and accepted. */
  termsVersion: string;
  acceptTerms: true;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface DemoAccount {
  email: string;
  password: string;
  role: UserRole;
  displayName: string;
  orgName: string | null;
}

// ---- Legal ----

export interface LegalSection {
  heading: string;
  body: string[];
}

export interface LegalPolicy {
  key: PolicyKey;
  version: string;
  title: string;
  effectiveDate: string;
  /** Plain-language key points shown above the full text. */
  summary: string[];
  sections: LegalSection[];
}
