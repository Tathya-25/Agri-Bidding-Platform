import crypto from 'node:crypto';
import { runInImmediateTransaction, type Db } from '../db/connection.ts';
import { ApiError } from '../middleware/errors.ts';
import type { ClientInfo } from '../utils/http.ts';
import type { UserRow } from './auth.ts';
import { expireOverdueOrders } from './expiry.ts';
import { assertCurrentTermsVersion, recordAcceptance } from './legal.ts';
import { links, notify } from './notifications.ts';
import { getProof } from './submissions.ts';
import { getReview } from './verification.ts';
import { assertOrderOwner, findOrderOrThrow, ORDER_COLUMNS, toWorkOrderBase, type OrderRow } from './workOrders.ts';
import { PLATFORM_LIABILITY_SUMMARY } from '../../shared/legal.ts';
import type {
  BidStatus,
  ContractDetail,
  ContractParty,
  ContractsResponse,
  ContractStatus,
  ContractSummary,
  ContractTab,
  VerificationOutcome,
} from '../../shared/types.ts';

// ---- Accepting a bid ----

export interface AcceptBidInput {
  orderId: string;
  bidId: string;
  termsVersion: string;
}

/**
 * The Producer picks the winner. Everything below happens together or not at all:
 * one bid accepted, the rest rejected, the order assigned, the contract created, the
 * Producer's Terms acceptance recorded, and every bidder told.
 */
export function acceptBid(db: Db, input: AcceptBidInput, producer: UserRow, client: ClientInfo, now = Date.now()): ContractSummary {
  // Commits on its own, before the accept's transaction: the 409 thrown below for an
  // overdue order would otherwise roll the expiry back with it.
  expireOverdueOrders(db, now);

  const contractId = crypto.randomUUID();
  runInImmediateTransaction(db, () => {
    const order = findOrderOrThrow(db, input.orderId);
    assertOrderOwner(order, producer);
    if (order.status === 'expired' || (order.status === 'open' && order.bidding_closes_at <= now)) {
      throw new ApiError(409, 'BIDDING_CLOSED', 'The bidding deadline has passed, so this work order has expired.');
    }
    const orderNotOpen = () => new ApiError(409, 'ORDER_NOT_OPEN', 'This work order is no longer open, so no bid can be accepted.');
    if (order.status !== 'open') throw orderNotOpen();

    const policyKey = assertCurrentTermsVersion('producer', input.termsVersion);

    const bidNotAcceptable = () => new ApiError(409, 'BID_NOT_ACCEPTABLE', 'This bid can no longer be accepted.');
    const bid = db
      .prepare('SELECT id, bidder_id, amount_inr, status FROM bids WHERE id = ? AND work_order_id = ?')
      .get(input.bidId, order.id) as { id: string; bidder_id: string; amount_inr: number; status: BidStatus } | undefined;
    if (!bid || bid.status !== 'pending') throw bidNotAcceptable();

    const accepted = db
      .prepare(`UPDATE bids SET status = 'accepted', decided_at = ? WHERE id = ? AND status = 'pending'`)
      .run(now, bid.id);
    if (Number(accepted.changes) !== 1) throw bidNotAcceptable();

    const losers = db
      .prepare(`UPDATE bids SET status = 'rejected', decided_at = ? WHERE work_order_id = ? AND status = 'pending' RETURNING bidder_id`)
      .all(now, order.id) as { bidder_id: string }[];

    const assigned = db
      .prepare(`UPDATE work_orders SET status = 'assigned', updated_at = ? WHERE id = ? AND status = 'open'`)
      .run(now, order.id);
    if (Number(assigned.changes) !== 1) throw orderNotOpen();

    // The latest ranking the Producer had asked for, if any.
    const recommendation = db
      .prepare('SELECT id FROM ai_recommendations WHERE work_order_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1')
      .get(order.id) as { id: string } | undefined;
    db.prepare(
      `INSERT INTO contracts (id, work_order_id, bid_id, producer_id, contractor_id, agreed_amount_inr, status, ai_recommendation_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
    ).run(contractId, order.id, bid.id, producer.id, bid.bidder_id, bid.amount_inr, recommendation?.id ?? null, now);

    recordAcceptance(db, {
      userId: producer.id,
      policyKey,
      policyVersion: input.termsVersion,
      context: 'accept_bid',
      subjectId: bid.id,
      now,
      ...client,
    });

    notify(db, {
      userId: bid.bidder_id,
      type: 'bid_accepted',
      title: 'Bid accepted: you are now the Contractor',
      body: `${producer.display_name} accepted your bid for ${order.title}.`,
      link: links.contract(contractId),
      now,
    });
    for (const loser of losers) {
      notify(db, {
        userId: loser.bidder_id,
        type: 'bid_rejected',
        title: 'Bid not selected',
        body: `Another bid was accepted for ${order.title}.`,
        link: links.archivedBids,
        now,
      });
    }
  });
  return getContractSummary(db, contractId);
}

// ---- Guards ----

export interface ContractGuardRow {
  id: string;
  work_order_id: string;
  producer_id: string;
  contractor_id: string;
  status: ContractStatus;
  /** The work order's title, for notifications. */
  title: string;
}

/** 404 for an unknown contract. */
export function findContractOrThrow(db: Db, contractId: string): ContractGuardRow {
  const row = db
    .prepare(
      `SELECT c.id, c.work_order_id, c.producer_id, c.contractor_id, c.status, w.title
         FROM contracts c JOIN work_orders w ON w.id = c.work_order_id WHERE c.id = ?`,
    )
    .get(contractId) as unknown as ContractGuardRow | undefined;
  if (!row) throw new ApiError(404, 'CONTRACT_NOT_FOUND', 'This contract does not exist.');
  return row;
}

/** 403 unless the user is one of the contract's two parties. Returns which one. */
export function assertContractParty(contract: ContractGuardRow, user: Pick<UserRow, 'id'>): ContractParty {
  if (contract.producer_id === user.id) return 'producer';
  if (contract.contractor_id === user.id) return 'contractor';
  throw new ApiError(403, 'FORBIDDEN', 'Only the Producer and the Contractor can see this contract.');
}

// ---- Reads: the contract's Producer and Contractor only ----

type ContractRow = OrderRow & {
  contract_id: string;
  contract_status: ContractStatus;
  contract_created_at: number;
  contract_verified_at: number | null;
  contractor_id: string;
  contractor_name: string;
  contractor_org: string | null;
  agreed_amount_inr: number;
  verification_outcome: VerificationOutcome | null;
  rating: number | null;
};

const SELECT_CONTRACT = `
  SELECT ${ORDER_COLUMNS},
         c.id AS contract_id, c.status AS contract_status, c.created_at AS contract_created_at,
         c.verified_at AS contract_verified_at, c.contractor_id,
         u.display_name AS contractor_name, u.org_name AS contractor_org,
         c.agreed_amount_inr, c.verification_outcome, r.rating
    FROM contracts c
    JOIN work_orders w ON w.id = c.work_order_id
    JOIN users p ON p.id = c.producer_id
    JOIN users u ON u.id = c.contractor_id
    LEFT JOIN reviews r ON r.contract_id = c.id`;

// Never add ai_recommendation_id: that ranking names every bidder and price, and bids are sealed.
function toContractSummary(row: ContractRow): ContractSummary {
  return {
    id: row.contract_id,
    status: row.contract_status,
    agreedAmountInr: row.agreed_amount_inr,
    verificationOutcome: row.verification_outcome,
    rating: row.rating,
    createdAt: row.contract_created_at,
    contractor: { id: row.contractor_id, displayName: row.contractor_name, orgName: row.contractor_org },
    order: toWorkOrderBase(row),
  };
}

/** Filters over `contracts c` (fixed SQL, no user input). */
const TAB_FILTERS: Record<ContractTab, string> = {
  active: `c.status <> 'verified'`,
  archived: `c.status = 'verified'`,
};

/** The user's contracts, newest first, whichever side of them the user is on. */
export function listContracts(db: Db, user: Pick<UserRow, 'id'>, tab: ContractTab): ContractsResponse {
  const isParty = '(c.producer_id = ?1 OR c.contractor_id = ?1)';
  const rows = db
    .prepare(`${SELECT_CONTRACT} WHERE ${isParty} AND ${TAB_FILTERS[tab]} ORDER BY c.created_at DESC`)
    .all(user.id) as unknown as ContractRow[];
  const counts = db
    .prepare(
      `SELECT COALESCE(SUM(${TAB_FILTERS.active}), 0) AS active, COALESCE(SUM(${TAB_FILTERS.archived}), 0) AS archived
         FROM contracts c WHERE ${isParty}`,
    )
    .get(user.id) as unknown as Record<ContractTab, number>;
  return { contracts: rows.map(toContractSummary), counts: { active: counts.active, archived: counts.archived } };
}

/** Not access-checked: the caller has made sure the viewer is a party to the contract. */
function findContractRow(db: Db, contractId: string): ContractRow {
  return db.prepare(`${SELECT_CONTRACT} WHERE c.id = ?`).get(contractId) as unknown as ContractRow;
}

/** Not access-checked: the caller has made sure the viewer is a party to the contract. */
function getContractSummary(db: Db, contractId: string): ContractSummary {
  return toContractSummary(findContractRow(db, contractId));
}

export function getContractDetail(db: Db, contractId: string, viewer: Pick<UserRow, 'id'>): ContractDetail {
  const party = assertContractParty(findContractOrThrow(db, contractId), viewer);
  const row = findContractRow(db, contractId);
  return {
    ...toContractSummary(row),
    viewer: party,
    verifiedAt: row.contract_verified_at,
    submission: getProof(db, contractId),
    review: getReview(db, contractId),
    liabilitySummary: PLATFORM_LIABILITY_SUMMARY,
  };
}
