import crypto from 'node:crypto';
import { runInImmediateTransaction, type Db } from '../../db/connection.ts';
import { ApiError } from '../../middleware/errors.ts';
import type { UserRow } from '../auth.ts';
import { listBidsForOrder } from '../bids.ts';
import { expireOverdueOrders } from '../expiry.ts';
import { assertOrderOwner, findOrderOrThrow } from '../workOrders.ts';
import { askGemini, type GeminiBackend } from './gemini.ts';
import { scoreBids, summarize } from './score.ts';
import type { AiRanking, RankedBid } from '../../../shared/types.ts';

function assertRankable(db: Db, orderId: string, producer: Pick<UserRow, 'id'>, now: number): void {
  const order = findOrderOrThrow(db, orderId);
  assertOrderOwner(order, producer);
  if (order.status === 'expired' || (order.status === 'open' && order.bidding_closes_at <= now)) {
    throw new ApiError(409, 'BIDDING_CLOSED', 'The bidding deadline has passed, so this work order has expired.');
  }
  if (order.status !== 'open') {
    throw new ApiError(409, 'ORDER_NOT_OPEN', 'This work order is no longer open, so its bids cannot be ranked.');
  }
}

/**
 * Ranks an open order's pending bids for its Producer and saves the result. Advice only:
 * accepting a bid is a separate request that the Producer makes.
 */
export async function rankBidsForOrder(
  db: Db,
  orderId: string,
  producer: Pick<UserRow, 'id'>,
  gemini: GeminiBackend | null,
): Promise<AiRanking> {
  const startedAt = Date.now();
  expireOverdueOrders(db, startedAt);
  assertRankable(db, orderId, producer, startedAt);

  const bids = listBidsForOrder(db, orderId, producer, startedAt).filter((b) => b.status === 'pending');
  if (bids.length === 0) throw new ApiError(409, 'NO_BIDS', 'There are no bids to rank yet.');

  const toScore = bids.map((b) => ({ ...b, bidId: b.id, bidderName: b.bidder.displayName }));
  const ranked = scoreBids(toScore);
  const detailed = ranked.map((s) => ({ ...toScore.find((b) => b.bidId === s.bidId)!, ...s }));

  // No transaction is open here: this can take seconds.
  const advice = gemini ? await askGemini(gemini, detailed) : null;

  const rankedBids: RankedBid[] = detailed.map((b, i) => ({
    rank: i + 1,
    bidId: b.bidId,
    amountInr: b.amountInr,
    bidder: { displayName: b.bidder.displayName, orgName: b.bidder.orgName },
    score: b.score,
    breakdown: b.breakdown,
    reasons: b.reasons,
    rationale: advice?.rationales.get(b.bidId) ?? null,
  }));
  const payload = {
    recommendedBidId: advice?.recommendedBidId ?? ranked[0].bidId,
    summary: advice?.summary ?? summarize(toScore, ranked),
    rankedBids,
  };
  const now = Date.now();
  const ranking: AiRanking = {
    recommendationId: crypto.randomUUID(),
    source: advice ? 'gemini' : 'deterministic',
    model: advice ? gemini!.model : null,
    createdAt: now,
    ...payload,
  };

  // The order may have been accepted, cancelled or expired while Gemini was thinking.
  expireOverdueOrders(db, now);
  runInImmediateTransaction(db, () => {
    assertRankable(db, orderId, producer, now);
    db.prepare(
      `INSERT INTO ai_recommendations (id, work_order_id, source, model, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(ranking.recommendationId, orderId, ranking.source, ranking.model, JSON.stringify(payload), now);
  });
  return ranking;
}
