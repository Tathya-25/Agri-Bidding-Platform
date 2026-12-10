// Deterministic bid scoring: pure functions, no database and no network, so the
// ranking works offline and the same bids always give the same answer.

import type { RankingReason, ReputationSummary, ScoreBreakdown } from '../../../shared/types.ts';
import { RANKING_WEIGHTS } from '../../../shared/constants.ts';

/** Where an unproven bidder starts: counted as this many extra jobs / reviews at the given level. */
const PRIOR_WEIGHT = 2;
const COMPLETION_PRIOR = 0.6;
const RATING_PRIOR = 3.5;

const HALF_DONE_VALUE = 0.5;
const MAX_STARS = 5;
/** Completed jobs that earn the full experience points. */
const FULL_EXPERIENCE_JOBS = 10;
/** A lead smaller than this many points is called close. */
const CLOSE_CALL_POINTS = 2;

export interface BidToScore {
  bidId: string;
  bidderName: string;
  amountInr: number;
  createdAt: number;
  reputation: ReputationSummary;
}

export interface BidScore {
  bidId: string;
  /** 0–100, the sum of `breakdown`. */
  score: number;
  breakdown: ScoreBreakdown;
  reasons: RankingReason[];
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;

export const jobCount = (r: ReputationSummary) => r.done + r.halfDone + r.notDone;

function breakdownOf(bid: BidToScore, lowest: number): ScoreBreakdown {
  const { done, halfDone, avgRating, reviewCount } = bid.reputation;
  const completion =
    (done + HALF_DONE_VALUE * halfDone + COMPLETION_PRIOR * PRIOR_WEIGHT) / (jobCount(bid.reputation) + PRIOR_WEIGHT);
  const rating = ((avgRating ?? 0) * reviewCount + RATING_PRIOR * PRIOR_WEIGHT) / (reviewCount + PRIOR_WEIGHT) / MAX_STARS;
  // Not Done jobs (no-shows included) are no evidence of experience, so they earn nothing here.
  const experience = Math.min(done + halfDone, FULL_EXPERIENCE_JOBS) / FULL_EXPERIENCE_JOBS;
  // Rounded here rather than in the UI, so the parts shown always add up to the score shown.
  return {
    price: round1(RANKING_WEIGHTS.price * (lowest / bid.amountInr)),
    completion: round1(RANKING_WEIGHTS.completion * completion),
    rating: round1(RANKING_WEIGHTS.rating * rating),
    experience: round1(RANKING_WEIGHTS.experience * experience),
  };
}

function reasonsFor(bid: BidToScore, lowest: number, bidCount: number): RankingReason[] {
  const reasons: RankingReason[] = [];
  const add = (tone: RankingReason['tone'], text: string) => reasons.push({ tone, text });
  const { done, halfDone, notDone, avgRating, reviewCount } = bid.reputation;

  if (bidCount === 1) {
    add('neutral', 'Only bid so far');
  } else if (bid.amountInr === lowest) {
    add('good', 'Lowest bid');
  } else {
    const extra = bid.amountInr - lowest;
    const percent = Math.round((extra / lowest) * 100);
    add('neutral', `${rupees(extra)}${percent >= 1 ? ` (${percent}%)` : ''} above the lowest bid`);
  }

  const jobs = jobCount(bid.reputation);
  if (jobs === 0) {
    add('neutral', 'New bidder — no completed history yet');
  } else {
    add(done === jobs ? 'good' : 'neutral', `${done}/${jobs} verified ${jobs === 1 ? 'job' : 'jobs'} Done`);
  }
  if (notDone > 0) add('bad', notDone === 1 ? 'Past Not Done outcome' : `${notDone} past Not Done outcomes`);
  if (halfDone > 0) add('neutral', halfDone === 1 ? 'Past Half Done outcome' : `${halfDone} past Half Done outcomes`);

  if (avgRating !== null) {
    const tone = avgRating >= 4 ? 'good' : avgRating < 3 ? 'bad' : 'neutral';
    add(tone, `Rated ${avgRating.toFixed(1)}/5 (${reviewCount} ${reviewCount === 1 ? 'review' : 'reviews'})`);
  }
  return reasons;
}

/** Best first. Equal scores: the cheaper bid, then the earlier one. */
export function scoreBids(bids: BidToScore[]): BidScore[] {
  const lowest = Math.min(...bids.map((b) => b.amountInr));
  return bids
    .map((bid) => {
      const breakdown = breakdownOf(bid, lowest);
      const score = round1(breakdown.price + breakdown.completion + breakdown.rating + breakdown.experience);
      return { bid, result: { bidId: bid.bidId, score, breakdown, reasons: reasonsFor(bid, lowest, bids.length) } };
    })
    .sort((a, b) => b.result.score - a.result.score || a.bid.amountInr - b.bid.amountInr || a.bid.createdAt - b.bid.createdAt)
    .map(({ result }) => result);
}

/** The overall recommendation in plain English. `ranked` is scoreBids(bids), and not empty. */
export function summarize(bids: BidToScore[], ranked: BidScore[]): string {
  const bidOf = (s: BidScore) => bids.find((b) => b.bidId === s.bidId)!;
  const [top, second] = ranked;
  const best = bidOf(top);
  const sentences: string[] = [];

  if (!second) {
    sentences.push(`${best.bidderName} is the only bidder so far, at ${rupees(best.amountInr)}.`);
  } else {
    const lead = round1(top.score - second.score);
    const runnerUp = bidOf(second).bidderName;
    sentences.push(
      lead < CLOSE_CALL_POINTS
        ? `Close call: ${best.bidderName} (${top.score.toFixed(1)}) and ${runnerUp} (${second.score.toFixed(1)}) score almost the same.`
        : `${best.bidderName} scores highest, ${lead.toFixed(1)} points ahead of ${runnerUp}.`,
    );
    const lowest = Math.min(...bids.map((b) => b.amountInr));
    sentences.push(
      best.amountInr === lowest
        ? `${best.bidderName} also has the lowest bid.`
        : `${best.bidderName} costs ${rupees(best.amountInr - lowest)} more than the lowest bid, but has a stronger track record.`,
    );
  }
  if (jobCount(best.reputation) === 0) sentences.push('This bidder has no completed jobs on AgriBids yet.');
  else if (best.reputation.notDone > 0) sentences.push('Note that this bidder has a past Not Done outcome.');
  return sentences.join(' ');
}
