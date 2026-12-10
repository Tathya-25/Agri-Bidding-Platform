import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scoreBids, summarize, type BidToScore } from '../services/ranking/score.ts';
import { RANKING_WEIGHTS } from '../../shared/constants.ts';
import type { ReputationSummary } from '../../shared/types.ts';

const NEW: ReputationSummary = { done: 0, halfDone: 0, notDone: 0, avgRating: null, reviewCount: 0 };
const reputation = (r: Partial<ReputationSummary>): ReputationSummary => ({ ...NEW, ...r });
const RELIABLE = reputation({ done: 3, avgRating: 5, reviewCount: 3 });
const NO_SHOW = reputation({ notDone: 1, avgRating: 2, reviewCount: 1 });

const bid = (name: string, amountInr: number, rep = NEW, createdAt = 0): BidToScore => ({
  bidId: name, bidderName: name, amountInr, createdAt, reputation: rep,
});
const order = (bids: BidToScore[]) => scoreBids(bids).map((s) => s.bidId);
const scoreOf = (bids: BidToScore[], name: string) => scoreBids(bids).find((s) => s.bidId === name)!;
const reasonsOf = (bids: BidToScore[], name: string) => scoreOf(bids, name).reasons.map((r) => r.text);

test('the weights are 45 / 25 / 20 / 10, and a perfect bid approaches 100', () => {
  assert.deepEqual(RANKING_WEIGHTS, { price: 45, completion: 25, rating: 20, experience: 10 });
  const perfect = scoreOf([bid('A', 100, reputation({ done: 1000, avgRating: 5, reviewCount: 1000 }))], 'A');
  assert.deepEqual(perfect.breakdown, { price: 45, completion: 25, rating: 20, experience: 10 });
  assert.equal(perfect.score, 100);
});

test('a new bidder starts from the priors: 0.6 completion and 3.5 stars', () => {
  // 25 × 0.6 = 15, and 20 × 3.5/5 = 14
  assert.deepEqual(scoreOf([bid('New', 100)], 'New').breakdown, { price: 45, completion: 15, rating: 14, experience: 0 });
});

test('history moves a bidder away from the priors, at a prior weight of 2', () => {
  const { breakdown } = scoreOf([bid('A', 100, reputation({ done: 1, halfDone: 1, avgRating: 4, reviewCount: 2 }))], 'A');
  assert.equal(breakdown.completion, 16.9); // 25 × (1 + 0.5 + 0.6×2) / (2 + 2) = 16.875
  assert.equal(breakdown.rating, 15); // 20 × (4×2 + 3.5×2) / (2 + 2) / 5
  assert.equal(breakdown.experience, 2);
});

test('price is scored against the lowest bid', () => {
  const bids = [bid('Cheap', 50), bid('Double', 100)];
  assert.equal(scoreOf(bids, 'Cheap').breakdown.price, 45);
  assert.equal(scoreOf(bids, 'Double').breakdown.price, 22.5);
});

test('price vs. reputation: a small premium is worth it for a good record, a large one is not', () => {
  assert.deepEqual(order([bid('Cheap', 30000), bid('Reliable', 33000, RELIABLE)]), ['Reliable', 'Cheap']);
  assert.deepEqual(order([bid('Cheap', 30000), bid('Reliable', 60000, RELIABLE)]), ['Cheap', 'Reliable']);
});

test('a bidder with a Not Done job ranks below a reliable one, even when slightly cheaper', () => {
  assert.deepEqual(order([bid('NoShow', 29000, NO_SHOW), bid('Reliable', 30000, RELIABLE)]), ['Reliable', 'NoShow']);
});

test('a bidder with a Not Done job ranks below an unproven one at the same price', () => {
  assert.deepEqual(order([bid('NoShow', 30000, NO_SHOW), bid('New', 30000)]), ['New', 'NoShow']);
});

test('no-shows earn no experience points', () => {
  assert.equal(scoreOf([bid('A', 100, reputation({ notDone: 10 }))], 'A').breakdown.experience, 0);
  assert.equal(scoreOf([bid('A', 100, reputation({ done: 2, halfDone: 1, notDone: 4 }))], 'A').breakdown.experience, 3);
});

test('the parts always add up to the score', () => {
  for (let i = 1; i < 60; i++) {
    const rep = reputation({ done: i % 7, halfDone: i % 3, notDone: i % 2, avgRating: 1 + (i % 5), reviewCount: i % 4 });
    for (const { score, breakdown: b } of scoreBids([bid('A', 1000 + 37 * i, rep), bid('B', 1000)])) {
      assert.ok(Math.abs(score - (b.price + b.completion + b.rating + b.experience)) < 1e-9);
      assert.ok(score >= 0 && score <= 100);
    }
  }
});

test('equal scores: the cheaper bid, then the earlier one', () => {
  assert.deepEqual(order([bid('Late', 100, NEW, 2), bid('Early', 100, NEW, 1)]), ['Early', 'Late']);
  // ₹1 apart on lakhs: the same score once rounded.
  assert.deepEqual(order([bid('Dearer', 500_001, NEW, 1), bid('Cheaper', 500_000, NEW, 2)]), ['Cheaper', 'Dearer']);
});

test('reasons are plain English', () => {
  const bids = [
    bid('New', 36000),
    bid('Reliable', 42000, RELIABLE),
    bid('Mixed', 38500, reputation({ done: 1, halfDone: 1, notDone: 2, avgRating: 2.25, reviewCount: 4 })),
    bid('Near', 36001, NO_SHOW),
  ];
  assert.deepEqual(reasonsOf(bids, 'New'), ['Lowest bid', 'New bidder — no completed history yet']);
  assert.deepEqual(reasonsOf(bids, 'Reliable'), ['₹6,000 (17%) above the lowest bid', '3/3 verified jobs Done', 'Rated 5.0/5 (3 reviews)']);
  assert.deepEqual(reasonsOf(bids, 'Mixed'), [
    '₹2,500 (7%) above the lowest bid',
    '1/4 verified jobs Done',
    '2 past Not Done outcomes',
    'Past Half Done outcome',
    'Rated 2.3/5 (4 reviews)',
  ]);
  assert.deepEqual(reasonsOf(bids, 'Near'), [
    '₹1 above the lowest bid', '0/1 verified job Done', 'Past Not Done outcome', 'Rated 2.0/5 (1 review)',
  ]);
  assert.deepEqual(reasonsOf([bid('Solo', 100)], 'Solo')[0], 'Only bid so far');
});

test('the summary explains the recommendation', () => {
  const say = (bids: BidToScore[]) => summarize(bids, scoreBids(bids));
  assert.equal(
    say([bid('Solo', 36000)]),
    'Solo is the only bidder so far, at ₹36,000. This bidder has no completed jobs on AgriBids yet.',
  );
  assert.match(say([bid('Cheap', 30000, NO_SHOW), bid('Reliable', 33000, RELIABLE)]), /^Reliable scores highest, [\d.]+ points ahead of Cheap\. Reliable costs ₹3,000 more than the lowest bid, but has a stronger track record\.$/);
  assert.match(say([bid('Best', 30000, RELIABLE), bid('Other', 33000)]), /Best also has the lowest bid\.$/);
  assert.match(say([bid('X', 100, RELIABLE, 1), bid('Y', 100, RELIABLE, 2)]), /^Close call: X \(.+\) and Y \(.+\) score almost the same\./);
  assert.match(say([bid('NoShow', 10000, NO_SHOW), bid('Reliable', 90000, RELIABLE)]), /Note that this bidder has a past Not Done outcome\.$/);
});
