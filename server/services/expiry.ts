import type { RequestHandler } from 'express';
import { getDb, runInImmediateTransaction, type Db } from '../db/connection.ts';
import { links, notify } from './notifications.ts';

/**
 * Lazy expiry: there is no cron job. Open orders whose bidding deadline has passed
 * become `expired`, together with their pending bids, the next time anyone looks.
 * The Producer and those bidders are notified.
 *
 * Runs in its own transaction, so never call it inside another one. A caller that
 * goes on to throw (e.g. a late bid's 409) must not roll the expiry back.
 *
 * Returns the number of orders expired.
 */
export function expireOverdueOrders(db: Db, now = Date.now()): number {
  // Indexed read first: the write lock is only taken when something is actually due.
  const due = db
    .prepare(`SELECT 1 FROM work_orders WHERE status = 'open' AND bidding_closes_at <= ? LIMIT 1`)
    .get(now);
  if (!due) return 0;

  return runInImmediateTransaction(db, () => {
    const expired = db
      .prepare(
        `UPDATE work_orders SET status = 'expired', updated_at = ?
          WHERE status = 'open' AND bidding_closes_at <= ?
        RETURNING id, producer_id, title`,
      )
      .all(now, now) as { id: string; producer_id: string; title: string }[];
    const expireBids = db.prepare(
      `UPDATE bids SET status = 'expired', decided_at = ? WHERE work_order_id = ? AND status = 'pending' RETURNING bidder_id`,
    );
    for (const order of expired) {
      const bidders = expireBids.all(now, order.id) as { bidder_id: string }[];
      notify(db, {
        userId: order.producer_id,
        type: 'order_expired',
        title: 'Work order expired',
        body: `Bidding on ${order.title} closed without an accepted bid.`,
        link: links.producerOrder(order.id),
        now,
      });
      for (const { bidder_id } of bidders) {
        notify(db, {
          userId: bidder_id,
          type: 'bid_expired',
          title: 'Bid expired',
          body: `Bidding on ${order.title} closed and no bid was accepted.`,
          link: links.archivedBids,
          now,
        });
      }
    }
    return expired.length;
  });
}

export const EXPIRY_SWEEP_INTERVAL_MS = 30_000;

/**
 * Middleware that runs the sweep at most once per interval. It is housekeeping: a
 * failure is logged and the request carries on (order and bid services check again).
 */
export function createExpirySweep(intervalMs = EXPIRY_SWEEP_INTERVAL_MS): RequestHandler {
  let lastRun = -Infinity;
  return (_req, _res, next) => {
    const now = Date.now();
    if (now - lastRun >= intervalMs) {
      lastRun = now;
      try {
        expireOverdueOrders(getDb(), now);
      } catch (err) {
        console.error('[expiry] sweep failed', err);
      }
    }
    next();
  };
}
