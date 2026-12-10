import crypto from 'node:crypto';
import { runInImmediateTransaction, type Db } from '../db/connection.ts';
import { ApiError } from '../middleware/errors.ts';
import { removeImage, saveImage } from '../middleware/upload.ts';
import type { ClientInfo } from '../utils/http.ts';
import type { UserRow } from './auth.ts';
import { expireOverdueOrders } from './expiry.ts';
import { assertCurrentTermsVersion, recordAcceptance } from './legal.ts';
import { links, notify } from './notifications.ts';
import type {
  BidStatus,
  MyBidSummary,
  MyOrdersResponse,
  ProducerOrderTab,
  WorkOrderBase,
  WorkOrderDetail,
  WorkOrderForBidder,
  WorkOrderForOwner,
  WorkOrderStatus,
} from '../../shared/types.ts';

export interface OrderRow {
  id: string;
  producer_id: string;
  title: string;
  crop_type: string;
  area_acres: number;
  village: string;
  district: string;
  state: string;
  location_note: string | null;
  description: string | null;
  image_path: string | null;
  image_is_placeholder: number;
  harvest_window_start: number | null;
  harvest_window_end: number | null;
  bidding_closes_at: number;
  status: WorkOrderStatus;
  created_at: number;
  updated_at: number;
  producer_name: string;
  producer_org: string | null;
}

/** Columns of OrderRow; needs `work_orders w` joined to `users p` on the producer. */
export const ORDER_COLUMNS = `w.id, w.producer_id, w.title, w.crop_type, w.area_acres, w.village, w.district, w.state,
  w.location_note, w.description, w.image_path, w.image_is_placeholder, w.harvest_window_start, w.harvest_window_end,
  w.bidding_closes_at, w.status, w.created_at, w.updated_at, p.display_name AS producer_name, p.org_name AS producer_org`;

/**
 * Copies field by field on purpose: a column added to a query later can never leak
 * into a response by accident (bids are sealed).
 */
export function toWorkOrderBase(row: OrderRow): WorkOrderBase {
  return {
    id: row.id,
    title: row.title,
    cropType: row.crop_type,
    areaAcres: row.area_acres,
    village: row.village,
    district: row.district,
    state: row.state,
    locationNote: row.location_note,
    description: row.description,
    imageUrl: row.image_path ? `/media/${row.image_path}` : null,
    imageIsPlaceholder: row.image_is_placeholder === 1,
    harvestWindowStart: row.harvest_window_start,
    harvestWindowEnd: row.harvest_window_end,
    biddingClosesAt: row.bidding_closes_at,
    status: row.status,
    createdAt: row.created_at,
    producer: { displayName: row.producer_name, orgName: row.producer_org },
  };
}

interface MyBidColumns {
  my_bid_id: string | null;
  my_bid_amount: number | null;
  my_bid_note: string | null;
  my_bid_status: BidStatus | null;
  my_bid_created_at: number | null;
}

function toMyBid(row: MyBidColumns): MyBidSummary | null {
  if (!row.my_bid_id) return null;
  return {
    id: row.my_bid_id,
    amountInr: row.my_bid_amount!,
    note: row.my_bid_note,
    status: row.my_bid_status!,
    createdAt: row.my_bid_created_at!,
  };
}

/** Orders as seen by `?` (the viewer's id): the only bid ever joined in is the viewer's own. */
const SELECT_FOR_VIEWER = `
  SELECT ${ORDER_COLUMNS},
         mb.id AS my_bid_id, mb.amount_inr AS my_bid_amount, mb.note AS my_bid_note,
         mb.status AS my_bid_status, mb.created_at AS my_bid_created_at
    FROM work_orders w
    JOIN users p ON p.id = w.producer_id
    LEFT JOIN bids mb ON mb.work_order_id = w.id AND mb.bidder_id = ?`;

const SELECT_FOR_OWNER = `
  SELECT ${ORDER_COLUMNS},
         (SELECT COUNT(*) FROM bids b WHERE b.work_order_id = w.id) AS bid_count,
         (SELECT c.id FROM contracts c WHERE c.work_order_id = w.id) AS contract_id
    FROM work_orders w
    JOIN users p ON p.id = w.producer_id`;

type ViewerRow = OrderRow & MyBidColumns;
type OwnerRow = OrderRow & { bid_count: number; contract_id: string | null };

function toOrderForBidder(row: ViewerRow): WorkOrderForBidder {
  return { ...toWorkOrderBase(row), viewer: 'bidder', myBid: toMyBid(row) };
}

function toOrderForOwner(row: OwnerRow): WorkOrderForOwner {
  return { ...toWorkOrderBase(row), viewer: 'owner', bidCount: row.bid_count, contractId: row.contract_id };
}

function getOrderForOwner(db: Db, orderId: string): WorkOrderForOwner {
  return toOrderForOwner(db.prepare(`${SELECT_FOR_OWNER} WHERE w.id = ?`).get(orderId) as unknown as OwnerRow);
}

// ---- Guards ----

interface OrderGuardRow {
  id: string;
  producer_id: string;
  title: string;
  status: WorkOrderStatus;
  bidding_closes_at: number;
}

/** 404 for an unknown order. */
export function findOrderOrThrow(db: Db, orderId: string): OrderGuardRow {
  const row = db
    .prepare('SELECT id, producer_id, title, status, bidding_closes_at FROM work_orders WHERE id = ?')
    .get(orderId) as unknown as OrderGuardRow | undefined;
  if (!row) throw new ApiError(404, 'ORDER_NOT_FOUND', 'This work order does not exist.');
  return row;
}

export function assertOrderOwner(order: Pick<OrderGuardRow, 'producer_id'>, user: Pick<UserRow, 'id'>): void {
  if (order.producer_id !== user.id) {
    throw new ApiError(403, 'FORBIDDEN', 'Only the Producer who posted this work order can do this.');
  }
}

// ---- Reads ----

/** The marketplace, soonest deadline first. */
export function listOpenOrders(db: Db, viewer: Pick<UserRow, 'id'>, now = Date.now()): WorkOrderForBidder[] {
  expireOverdueOrders(db, now);
  const rows = db
    .prepare(`${SELECT_FOR_VIEWER} WHERE w.status = 'open' ORDER BY w.bidding_closes_at, w.created_at`)
    .all(viewer.id) as unknown as ViewerRow[];
  return rows.map(toOrderForBidder);
}

const ARCHIVED_STATUSES = `('closed', 'expired', 'cancelled')`;

export function listMyOrders(db: Db, producer: Pick<UserRow, 'id'>, tab: ProducerOrderTab, now = Date.now()): MyOrdersResponse {
  expireOverdueOrders(db, now);
  const filter =
    tab === 'open'
      ? `w.status = 'open' ORDER BY w.bidding_closes_at, w.created_at`
      : `w.status IN ${ARCHIVED_STATUSES} ORDER BY w.updated_at DESC`;
  const rows = db.prepare(`${SELECT_FOR_OWNER} WHERE w.producer_id = ? AND ${filter}`).all(producer.id) as unknown as OwnerRow[];

  const counts = db
    .prepare(
      `SELECT (SELECT COUNT(*) FROM work_orders WHERE producer_id = ?1 AND status = 'open') AS open,
              (SELECT COUNT(*) FROM contracts WHERE producer_id = ?1 AND status <> 'verified') AS active_contracts,
              (SELECT COUNT(*) FROM work_orders WHERE producer_id = ?1 AND status IN ${ARCHIVED_STATUSES}) AS archived`,
    )
    .get(producer.id) as unknown as { open: number; active_contracts: number; archived: number };

  return {
    orders: rows.map(toOrderForOwner),
    counts: { open: counts.open, activeContracts: counts.active_contracts, archived: counts.archived },
  };
}

/** Visible to the owner, to any bidder while it is open, and afterwards only to bidders who bid on it. */
export function getOrderDetail(db: Db, orderId: string, viewer: Pick<UserRow, 'id' | 'role'>, now = Date.now()): WorkOrderDetail {
  expireOverdueOrders(db, now);
  const order = findOrderOrThrow(db, orderId);
  if (order.producer_id === viewer.id) return getOrderForOwner(db, orderId);

  const row = db.prepare(`${SELECT_FOR_VIEWER} WHERE w.id = ?`).get(viewer.id, orderId) as unknown as ViewerRow;
  const visible = viewer.role === 'bidder' && (row.status === 'open' || row.my_bid_id !== null);
  if (!visible) throw new ApiError(403, 'FORBIDDEN', 'You do not have access to this work order.');
  return toOrderForBidder(row);
}

// ---- Writes ----

export interface NewWorkOrder {
  title?: string | null;
  cropType: string;
  areaAcres: number;
  village: string;
  district: string;
  state: string;
  locationNote?: string | null;
  description?: string | null;
  harvestWindowStart: number;
  harvestWindowEnd: number;
  biddingClosesAt: number;
  termsVersion: string;
}

export interface CreateOrderContext {
  producer: UserRow;
  image: Buffer | null;
  uploadsDir: string;
  client: ClientInfo;
}

/** Saves the order and the Producer's Terms acceptance together; the photo is removed again if that fails. */
export async function createWorkOrder(db: Db, input: NewWorkOrder, ctx: CreateOrderContext): Promise<WorkOrderForOwner> {
  const policyKey = assertCurrentTermsVersion('producer', input.termsVersion);
  const imagePath = ctx.image ? await saveImage(ctx.uploadsDir, 'orders', ctx.image) : null;
  const id = crypto.randomUUID();
  const now = Date.now();
  const acres = `${input.areaAcres} ${input.areaAcres === 1 ? 'acre' : 'acres'}`;
  const title = input.title ?? `${input.cropType} harvesting – ${acres}`;

  try {
    runInImmediateTransaction(db, () => {
      db.prepare(
        `INSERT INTO work_orders (id, producer_id, title, crop_type, area_acres, village, district, state, location_note,
                                  description, image_path, harvest_window_start, harvest_window_end,
                                  bidding_closes_at, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)`,
      ).run(
        id, ctx.producer.id, title, input.cropType, input.areaAcres, input.village, input.district, input.state,
        input.locationNote ?? null, input.description ?? null, imagePath, input.harvestWindowStart, input.harvestWindowEnd,
        input.biddingClosesAt, now, now,
      );
      recordAcceptance(db, {
        userId: ctx.producer.id,
        policyKey,
        policyVersion: input.termsVersion,
        context: 'post_order',
        subjectId: id,
        now,
        ...ctx.client,
      });
    });
  } catch (err) {
    if (imagePath) await removeImage(ctx.uploadsDir, imagePath);
    throw err;
  }
  return getOrderForOwner(db, id);
}

/** Open orders only. Pending bids are rejected with it, and their bidders told. */
export function cancelWorkOrder(db: Db, orderId: string, producer: Pick<UserRow, 'id'>, now = Date.now()): WorkOrderForOwner {
  expireOverdueOrders(db, now);
  runInImmediateTransaction(db, () => {
    const order = findOrderOrThrow(db, orderId);
    assertOrderOwner(order, producer);
    const { changes } = db
      .prepare(`UPDATE work_orders SET status = 'cancelled', updated_at = ? WHERE id = ? AND status = 'open'`)
      .run(now, orderId);
    if (Number(changes) !== 1) {
      throw new ApiError(409, 'ORDER_NOT_OPEN', 'Only an open work order can be cancelled.');
    }
    const rejected = db
      .prepare(`UPDATE bids SET status = 'rejected', decided_at = ? WHERE work_order_id = ? AND status = 'pending' RETURNING bidder_id`)
      .all(now, orderId) as { bidder_id: string }[];
    for (const { bidder_id } of rejected) {
      notify(db, {
        userId: bidder_id,
        type: 'order_cancelled',
        title: 'Work order cancelled',
        body: `The Producer cancelled ${order.title}, so your bid is closed.`,
        link: links.archivedBids,
        now,
      });
    }
  });
  return getOrderForOwner(db, orderId);
}
