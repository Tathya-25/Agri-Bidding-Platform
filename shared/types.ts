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
