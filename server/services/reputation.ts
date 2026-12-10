import type { Db } from '../db/connection.ts';
import { ApiError } from '../middleware/errors.ts';
import { findUserById } from './auth.ts';
import type { ReputationSummary, UserReputation, VerificationOutcome } from '../../shared/types.ts';

const RECENT_REVIEWS = 10;

const NO_HISTORY: ReputationSummary = { done: 0, halfDone: 0, notDone: 0, avgRating: null, reviewCount: 0 };

interface ReputationRow {
  contractor_id: string;
  done: number;
  half_done: number;
  not_done: number;
  avg_rating: number | null;
  review_count: number;
}

/** Track records from verified contracts only. Every requested user is in the result, with zeros if new. */
export function getReputations(db: Db, userIds: string[]): Map<string, ReputationSummary> {
  const result = new Map<string, ReputationSummary>(userIds.map((id) => [id, { ...NO_HISTORY }]));
  if (userIds.length === 0) return result;

  const rows = db
    .prepare(
      `SELECT c.contractor_id,
              SUM(c.verification_outcome = 'done')      AS done,
              SUM(c.verification_outcome = 'half_done') AS half_done,
              SUM(c.verification_outcome = 'not_done')  AS not_done,
              AVG(r.rating)                             AS avg_rating,
              COUNT(r.id)                               AS review_count
         FROM contracts c
         LEFT JOIN reviews r ON r.contract_id = c.id
        WHERE c.status = 'verified'
          AND c.contractor_id IN (SELECT value FROM json_each(?))
        GROUP BY c.contractor_id`,
    )
    .all(JSON.stringify(userIds)) as unknown as ReputationRow[];

  for (const r of rows) {
    result.set(r.contractor_id, {
      done: r.done,
      halfDone: r.half_done,
      notDone: r.not_done,
      avgRating: r.avg_rating,
      reviewCount: r.review_count,
    });
  }
  return result;
}

interface ReviewRow {
  crop_type: string;
  verification_outcome: VerificationOutcome;
  rating: number;
  body: string;
  reviewer_name: string;
  created_at: number;
}

/** One person's track record: for themselves, or for a Producer deciding on a bid. */
export function getUserReputation(db: Db, userId: string): UserReputation {
  const user = findUserById(db, userId);
  if (!user) throw new ApiError(404, 'USER_NOT_FOUND', 'This user does not exist.');

  // The agreed amount and the contract's id stay between its two parties.
  const reviews = db
    .prepare(
      `SELECT w.crop_type, c.verification_outcome, r.rating, r.body, p.display_name AS reviewer_name, r.created_at
         FROM reviews r
         JOIN contracts c ON c.id = r.contract_id
         JOIN work_orders w ON w.id = c.work_order_id
         JOIN users p ON p.id = r.producer_id
        WHERE r.contractor_id = ? AND c.status = 'verified'
        ORDER BY r.created_at DESC, r.rowid DESC LIMIT ${RECENT_REVIEWS}`,
    )
    .all(userId) as unknown as ReviewRow[];

  return {
    user: { id: user.id, displayName: user.display_name, orgName: user.org_name },
    reputation: getReputations(db, [userId]).get(userId)!,
    recentReviews: reviews.map((r) => ({
      cropType: r.crop_type,
      outcome: r.verification_outcome,
      rating: r.rating,
      body: r.body,
      reviewerName: r.reviewer_name,
      createdAt: r.created_at,
    })),
  };
}
