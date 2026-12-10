import type { Db } from '../db/connection.ts';
import type { ReputationSummary } from '../../shared/types.ts';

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
