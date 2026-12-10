import crypto from 'node:crypto';
import { runInImmediateTransaction, type Db } from '../db/connection.ts';
import { ApiError } from '../middleware/errors.ts';
import type { ClientInfo } from '../utils/http.ts';
import type { UserRow } from './auth.ts';
import { expireOverdueOrders } from './expiry.ts';
import { assertCurrentTermsVersion, recordAcceptance } from './legal.ts';
import { links, notify } from './notifications.ts';
import { getReputations } from './reputation.ts';
import { assertOrderOwner, findOrderOrThrow, ORDER_COLUMNS, toWorkOrderBase, type OrderRow } from './workOrders.ts';
import type {
  BidForOwner,
  BidStatus,
  ContractStatus,
  MyBid,
  MyBidsResponse,
  MyBidsTab,
  MyBidSummary,
  VerificationOutcome,
} from '../../shared/types.ts';

export interface NewBid {
  orderId: string;
  amountInr: number;
  note: string | null;
  termsVersion: string;
}

export function placeBid(db: Db, input: NewBid, bidder: UserRow, client: ClientInfo, now = Date.now()): MyBidSummary {
  const policyKey = assertCurrentTermsVersion('bidder', input.termsVersion);

  // Commits on its own, before the bid's transaction: the 409 thrown below for a
  // late bid would otherwise roll the expiry back with it.
  expireOverdueOrders(db, now);

  return runInImmediateTransaction(db, () => {
    // Re-checked under the write lock, so an order cannot be assigned or cancelled in between.
    const order = findOrderOrThrow(db, input.orderId);
    if (order.status === 'expired' || (order.status === 'open' && order.bidding_closes_at <= now)) {
      throw new ApiError(409, 'BIDDING_CLOSED', 'Bidding on this work order has closed.');
    }
    if (order.status !== 'open') {
      throw new ApiError(409, 'ORDER_NOT_OPEN', 'This work order is no longer open for bids.');
    }
    // UNIQUE(work_order_id, bidder_id) backs this up in the database.
    const existing = db.prepare('SELECT 1 FROM bids WHERE work_order_id = ? AND bidder_id = ?').get(order.id, bidder.id);
    if (existing) {
      throw new ApiError(409, 'DUPLICATE_BID', 'You have already placed a bid on this work order.');
    }

    const bid: MyBidSummary = {
      id: crypto.randomUUID(),
      amountInr: input.amountInr,
      note: input.note,
      status: 'pending',
      createdAt: now,
    };
    db.prepare(
      `INSERT INTO bids (id, work_order_id, bidder_id, amount_inr, note, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(bid.id, order.id, bidder.id, bid.amountInr, bid.note, bid.status, bid.createdAt);
    recordAcceptance(db, {
      userId: bidder.id,
      policyKey,
      policyVersion: input.termsVersion,
      context: 'place_bid',
      subjectId: bid.id,
      now,
      ...client,
    });
    notify(db, {
      userId: order.producer_id,
      type: 'bid_placed',
      title: 'New bid received',
      body: `${bidder.display_name} placed a bid on ${order.title}.`,
      link: links.producerOrder(order.id),
      now,
    });
    return bid;
  });
}

interface OwnerBidRow {
  id: string;
  bidder_id: string;
  amount_inr: number;
  note: string | null;
  status: BidStatus;
  created_at: number;
  display_name: string;
  org_name: string | null;
}

/** Every bid on an order, cheapest first, for its owner only. */
export function listBidsForOrder(db: Db, orderId: string, viewer: Pick<UserRow, 'id'>, now = Date.now()): BidForOwner[] {
  expireOverdueOrders(db, now);
  assertOrderOwner(findOrderOrThrow(db, orderId), viewer);

  const rows = db
    .prepare(
      `SELECT b.id, b.bidder_id, b.amount_inr, b.note, b.status, b.created_at, u.display_name, u.org_name
         FROM bids b JOIN users u ON u.id = b.bidder_id
        WHERE b.work_order_id = ?
        ORDER BY b.amount_inr, b.created_at`,
    )
    .all(orderId) as unknown as OwnerBidRow[];

  const reputations = getReputations(db, rows.map((r) => r.bidder_id));
  return rows.map((r) => ({
    id: r.id,
    amountInr: r.amount_inr,
    note: r.note,
    status: r.status,
    createdAt: r.created_at,
    // No email or phone: contact details are not part of bidding.
    bidder: { id: r.bidder_id, displayName: r.display_name, orgName: r.org_name },
    reputation: reputations.get(r.bidder_id)!,
  }));
}

/** Filters over `bids b LEFT JOIN contracts c` (fixed SQL, no user input). */
const TAB_FILTERS: Record<MyBidsTab, string> = {
  submitted: '1 = 1', // every bid this bidder has placed, whatever its status
  approved: `(b.status = 'accepted' AND c.status <> 'verified')`,
  archived: `(b.status IN ('rejected', 'expired') OR (b.status = 'accepted' AND c.status = 'verified'))`,
};

type MyBidRow = OrderRow & {
  bid_id: string;
  bid_amount: number;
  bid_note: string | null;
  bid_status: BidStatus;
  bid_created_at: number;
  contract_id: string | null;
  contract_status: ContractStatus | null;
  contract_amount: number | null;
  contract_outcome: VerificationOutcome | null;
  contract_rating: number | null;
};

function toMyBid(row: MyBidRow): MyBid {
  return {
    id: row.bid_id,
    amountInr: row.bid_amount,
    note: row.bid_note,
    status: row.bid_status,
    createdAt: row.bid_created_at,
    order: toWorkOrderBase(row),
    contract: row.contract_id
      ? {
          id: row.contract_id,
          status: row.contract_status!,
          agreedAmountInr: row.contract_amount!,
          verificationOutcome: row.contract_outcome,
          rating: row.contract_rating,
        }
      : null,
  };
}

export function listMyBids(db: Db, bidder: Pick<UserRow, 'id'>, tab: MyBidsTab, now = Date.now()): MyBidsResponse {
  expireOverdueOrders(db, now);

  const rows = db
    .prepare(
      `SELECT ${ORDER_COLUMNS},
              b.id AS bid_id, b.amount_inr AS bid_amount, b.note AS bid_note, b.status AS bid_status,
              b.created_at AS bid_created_at,
              c.id AS contract_id, c.status AS contract_status, c.agreed_amount_inr AS contract_amount,
              c.verification_outcome AS contract_outcome, r.rating AS contract_rating
         FROM bids b
         JOIN work_orders w ON w.id = b.work_order_id
         JOIN users p ON p.id = w.producer_id
         LEFT JOIN contracts c ON c.bid_id = b.id
         LEFT JOIN reviews r ON r.contract_id = c.id
        WHERE b.bidder_id = ? AND ${TAB_FILTERS[tab]}
        ORDER BY b.created_at DESC`,
    )
    .all(bidder.id) as unknown as MyBidRow[];

  const counts = db
    .prepare(
      `SELECT COUNT(*) AS submitted,
              COALESCE(SUM(${TAB_FILTERS.approved}), 0) AS approved,
              COALESCE(SUM(${TAB_FILTERS.archived}), 0) AS archived
         FROM bids b LEFT JOIN contracts c ON c.bid_id = b.id
        WHERE b.bidder_id = ?`,
    )
    .get(bidder.id) as unknown as Record<MyBidsTab, number>;

  return {
    bids: rows.map(toMyBid),
    counts: { submitted: counts.submitted, approved: counts.approved, archived: counts.archived },
  };
}
