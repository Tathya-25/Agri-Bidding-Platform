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

/** The platform's role in short, shown on every contract. */
export interface LiabilitySummary {
  heading: string;
  points: string[];
}

// ---- Work orders & sealed bids (Slice 2) ----

/** Fields of a work order that everyone allowed to see the order may see. */
export interface WorkOrderBase {
  id: string;
  title: string;
  cropType: string;
  areaAcres: number;
  village: string;
  district: string;
  state: string;
  locationNote: string | null;
  description: string | null;
  /** `/media/orders/...`, or null when the producer added no photo. */
  imageUrl: string | null;
  imageIsPlaceholder: boolean;
  harvestWindowStart: number | null;
  harvestWindowEnd: number | null;
  biddingClosesAt: number;
  status: WorkOrderStatus;
  createdAt: number;
  producer: { displayName: string; orgName: string | null };
}

/** A bidder's own bid. */
export interface MyBidSummary {
  id: string;
  amountInr: number;
  note: string | null;
  status: BidStatus;
  createdAt: number;
}

/**
 * The view of an order for anyone but its owner. Bids are sealed: it never holds
 * another bidder's data, nor how many bids there are.
 */
export interface WorkOrderForBidder extends WorkOrderBase {
  viewer: 'bidder';
  myBid: MyBidSummary | null;
}

/** The owner's view of an order. */
export interface WorkOrderForOwner extends WorkOrderBase {
  viewer: 'owner';
  bidCount: number;
  /** Set once a bid has been accepted. */
  contractId: string | null;
}

export type WorkOrderDetail = WorkOrderForBidder | WorkOrderForOwner;

export type ProducerOrderTab = 'open' | 'archived';

export interface MyOrdersResponse {
  orders: WorkOrderForOwner[];
  counts: { open: number; activeContracts: number; archived: number };
}

/** A contractor's track record, from verified contracts only. */
export interface ReputationSummary {
  done: number;
  halfDone: number;
  notDone: number;
  /** Average star rating (1–5), or null with no reviews yet. */
  avgRating: number | null;
  reviewCount: number;
}

/** A past review, as other Producers see it: no amount, and nothing that identifies the contract. */
export interface ReputationReview {
  cropType: string;
  outcome: VerificationOutcome;
  rating: number;
  body: string;
  reviewerName: string;
  createdAt: number;
}

export interface UserReputation {
  user: { id: string; displayName: string; orgName: string | null };
  reputation: ReputationSummary;
  /** Newest first. */
  recentReviews: ReputationReview[];
}

/** A bid as the owner of the order sees it. */
export interface BidForOwner {
  id: string;
  amountInr: number;
  note: string | null;
  status: BidStatus;
  createdAt: number;
  bidder: { id: string; displayName: string; orgName: string | null };
  reputation: ReputationSummary;
}

export interface PlaceBidRequest {
  amountInr: number;
  note?: string;
  /** Version of the Bidder Terms the user was shown and accepted. */
  termsVersion: string;
}

export type MyBidsTab = 'submitted' | 'approved' | 'archived';

/** A bidder's own bid, with the order it was placed on and (if it won) the contract. */
export interface MyBid extends MyBidSummary {
  order: WorkOrderBase;
  contract: ContractBase | null;
}

export interface MyBidsResponse {
  bids: MyBid[];
  counts: Record<MyBidsTab, number>;
}

// ---- Contracts (Slice 3) ----

export interface AcceptBidRequest {
  bidId: string;
  /** Version of the Producer Terms the user was shown and accepted. */
  termsVersion: string;
}

export interface ContractBase {
  id: string;
  status: ContractStatus;
  agreedAmountInr: number;
  /** Set once the Producer has verified the work, with the star rating (1–5). */
  verificationOutcome: VerificationOutcome | null;
  rating: number | null;
}

/** A contract as either of its parties sees it. The Producer is `order.producer`. */
export interface ContractSummary extends ContractBase {
  /** When the bid was accepted. */
  createdAt: number;
  contractor: { id: string; displayName: string; orgName: string | null };
  order: WorkOrderBase;
}

export type ContractTab = 'active' | 'archived';

// ---- Contract workspace (Slice 5) ----

/** Which side of a contract someone is on. Derived from the contract, never from the account's role. */
export type ContractParty = 'producer' | 'contractor';

export interface ProofPhoto {
  id: string;
  /** `/api/contracts/:id/photos/:photoId`, for the contract's two parties only. */
  url: string;
  /** A seeded placeholder rather than an uploaded photo. */
  isPlaceholder: boolean;
}

/** The Contractor's proof of completion. One per contract. */
export interface ProofSubmission {
  note: string | null;
  submittedAt: number;
  photos: ProofPhoto[];
}

/** The Producer's final review. One per contract. */
export interface ContractReview {
  rating: number;
  body: string;
  createdAt: number;
}

/** Everything the contract's page shows. */
export interface ContractDetail extends ContractSummary {
  viewer: ContractParty;
  verifiedAt: number | null;
  /** Null until the Contractor submits proof, and for good after a no-show. */
  submission: ProofSubmission | null;
  /** Null until the Producer verifies the work. */
  review: ContractReview | null;
  liabilitySummary: LiabilitySummary;
}

export interface VerifyContractRequest {
  outcome: VerificationOutcome;
  /** 1–5. */
  rating: number;
  review: string;
  /**
   * The status the Producer was looking at. The verdict is final, so if the Contractor
   * has submitted proof since then, the server refuses with 409 `CONTRACT_CHANGED`.
   */
  expectedStatus?: ContractStatus;
}

export interface ContractComment {
  id: string;
  authorName: string;
  authorParty: ContractParty;
  isMine: boolean;
  body: string;
  createdAt: number;
}

export interface ContractsResponse {
  contracts: ContractSummary[];
  counts: Record<ContractTab, number>;
}

// ---- AI-assisted bid ranking (Slice 4) ----

/** Points earned per part, out of RANKING_WEIGHTS. They add up to the score. */
export interface ScoreBreakdown {
  price: number;
  completion: number;
  rating: number;
  experience: number;
}

export interface RankingReason {
  tone: 'good' | 'neutral' | 'bad';
  text: string;
}

export interface RankedBid {
  /** 1 is the highest score. */
  rank: number;
  bidId: string;
  amountInr: number;
  bidder: { displayName: string; orgName: string | null };
  /** 0–100. */
  score: number;
  breakdown: ScoreBreakdown;
  reasons: RankingReason[];
  /** Gemini's comment on this bid; null with offline scoring. */
  rationale: string | null;
}

export type RankingSource = 'gemini' | 'deterministic';

/** Advice for the Producer, as of `createdAt`. Nothing is accepted by it. */
export interface AiRanking {
  recommendationId: string;
  source: RankingSource;
  model: string | null;
  createdAt: number;
  /** Usually the top score, but Gemini may pick another bid. */
  recommendedBidId: string;
  summary: string;
  /** Highest score first. */
  rankedBids: RankedBid[];
}

// ---- Notifications (Slice 3) ----

export type NotificationType =
  | 'bid_placed'
  | 'bid_accepted'
  | 'bid_rejected'
  | 'bid_expired'
  | 'order_cancelled'
  | 'order_expired'
  | 'submission'
  | 'verified'
  | 'comment';

/** Named to avoid the browser's own `Notification`. */
export interface AppNotification {
  id: string;
  type: NotificationType;
  title: string;
  body: string | null;
  /** In-app path to open. */
  link: string | null;
  isRead: boolean;
  createdAt: number;
}

export interface UnreadCountResponse {
  unreadCount: number;
}

export interface NotificationsResponse extends UnreadCountResponse {
  /** Newest first, at most 100. */
  notifications: AppNotification[];
}
