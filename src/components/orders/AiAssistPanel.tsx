import React, { useState } from 'react';
import { RefreshCw, Sparkles, Star, WifiOff } from 'lucide-react';
import { formatDistanceToNowStrict } from 'date-fns';
import toast from 'react-hot-toast';
import { ApiError, errorMessage, workOrdersApi } from '../../services/api';
import { Button } from '../ui/Button';
import { cn } from '../../utils/cn';
import { formatInr } from '../../utils/format';
import { RANKING_WEIGHTS } from '@/shared/constants';
import type { AiRanking, BidForOwner, RankedBid, RankingReason, RankingSource, ScoreBreakdown } from '@/shared/types';

interface AiAssistPanelProps {
  /** Render with `key={orderId}`: the ranking belongs to one order. */
  orderId: string;
  bids: BidForOwner[];
  /** False once the deadline has passed. */
  canAccept: boolean;
  /** Opens the accept dialog. Nothing is ever accepted from here directly. */
  onAccept: (bid: BidForOwner) => void;
  /** The page is out of date: the server said the order or its bids have changed. */
  onChanged: () => void;
}

/** Advice on an open order's bids. The Producer always decides. */
export const AiAssistPanel: React.FC<AiAssistPanelProps> = ({ orderId, bids, canAccept, onAccept, onChanged }) => {
  const [ranking, setRanking] = useState<AiRanking | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const pending = bids.filter((b) => b.status === 'pending');
  const newBids = ranking ? pending.filter((b) => !ranking.rankedBids.some((r) => r.bidId === b.id)).length : 0;
  const top = ranking?.rankedBids[0];
  const pick = ranking?.rankedBids.find((b) => b.bidId === ranking.recommendedBidId);

  const run = async () => {
    setIsLoading(true);
    try {
      setRanking((await workOrdersApi.aiRanking(orderId)).ranking);
    } catch (err) {
      toast.error(errorMessage(err, 'Could not rank the bids.'));
      if (err instanceof ApiError && err.status === 409) onChanged();
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <section aria-labelledby="ai-assist-title" aria-busy={isLoading} className="mb-6 rounded-xl border border-emerald-200 bg-white shadow-sm">
      <header className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <div>
          <h2 id="ai-assist-title" className="flex flex-wrap items-center gap-2 text-lg font-bold text-neutral-900">
            <Sparkles className="h-5 w-5 text-emerald-600" /> AI Assist
            {ranking && <SourceBadge source={ranking.source} />}
          </h2>
          <p className="mt-0.5 text-sm text-neutral-500">Compares price and past work. You decide which bid to accept.</p>
        </div>
        <Button type="button" variant={ranking ? 'outline' : 'primary'} onClick={run} disabled={isLoading || !canAccept || pending.length === 0}>
          <RefreshCw className={cn('mr-1.5 h-4 w-4', isLoading && 'animate-spin', !ranking && !isLoading && 'hidden')} />
          {isLoading ? 'Comparing bids…' : ranking ? 'Refresh ranking' : 'Run AI ranking'}
        </Button>
      </header>

      {pending.length === 0 && (
        <p className="border-t border-neutral-100 px-5 py-3 text-sm text-neutral-600">You can rank the bids once the first one arrives.</p>
      )}

      {ranking && pick && top && (
        <div role="status" className={cn('border-t border-neutral-100 px-5 py-4', isLoading && 'opacity-60')}>
          {newBids > 0 && (
            <p className="mb-3 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
              {newBids === 1 ? '1 new bid' : `${newBids} new bids`} since this ranking. Refresh it to include {newBids === 1 ? 'it' : 'them'}.
            </p>
          )}
          <p className="text-sm leading-relaxed text-neutral-800">{ranking.summary}</p>
          {pick.bidId !== top.bidId && (
            <p className="mt-2 text-sm text-neutral-600">
              Gemini recommends {pick.bidder.displayName}, although {top.bidder.displayName} has the highest score.
            </p>
          )}
          <ol className="mt-4 divide-y divide-neutral-100 border-t border-neutral-100">
            {ranking.rankedBids.map((ranked) => {
              const bid = pending.find((b) => b.id === ranked.bidId);
              return (
                <RankedBidRow
                  key={ranked.bidId}
                  ranked={ranked}
                  isRecommended={ranked.bidId === ranking.recommendedBidId}
                  onAccept={bid && canAccept ? () => onAccept(bid) : undefined}
                />
              );
            })}
          </ol>
          <p className="border-t border-neutral-100 pt-3 text-xs text-neutral-500">
            Ranked {formatDistanceToNowStrict(ranking.createdAt, { addSuffix: true })}. Scores are out of 100.
          </p>
        </div>
      )}
    </section>
  );
};

const SourceBadge = ({ source }: { source: RankingSource }) =>
  source === 'gemini' ? (
    <span className="inline-flex items-center gap-1 rounded-full bg-violet-100 px-2.5 py-0.5 text-xs font-semibold text-violet-800">
      <Sparkles className="h-3 w-3" /> Gemini AI
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 rounded-full bg-neutral-200 px-2.5 py-0.5 text-xs font-semibold text-neutral-700">
      <WifiOff className="h-3 w-3" /> Offline Scoring
    </span>
  );

const REASON_STYLES: Record<RankingReason['tone'], string> = {
  good: 'bg-emerald-100 text-emerald-800',
  neutral: 'bg-neutral-100 text-neutral-700',
  bad: 'bg-red-100 text-red-800',
};

interface RankedBidRowProps {
  ranked: RankedBid;
  isRecommended: boolean;
  /** Set only while this bid can be accepted. */
  onAccept?: () => void;
}

const RankedBidRow: React.FC<RankedBidRowProps> = ({ ranked, isRecommended, onAccept }) => (
  <li className="py-4">
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-bold text-neutral-900">
          <span>
            {ranked.rank}. {ranked.bidder.displayName}
          </span>
          {isRecommended && (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2 py-0.5 text-xs font-semibold text-white">
              <Star className="h-3 w-3 fill-current" /> Recommended
            </span>
          )}
        </p>
        <p className="text-sm text-neutral-600">
          {formatInr(ranked.amountInr)}
          {ranked.bidder.orgName && ` · ${ranked.bidder.orgName}`}
        </p>
      </div>
      <p className="shrink-0 text-right">
        <span className="text-2xl font-bold text-neutral-900">{ranked.score.toFixed(1)}</span>
        <span className="block text-xs text-neutral-500">score</span>
      </p>
    </div>

    <ul className="mt-2 flex flex-wrap gap-1.5">
      {ranked.reasons.map((reason) => (
        <li key={reason.text} className={cn('rounded-full px-2 py-0.5 text-xs font-medium', REASON_STYLES[reason.tone])}>
          {reason.text}
        </li>
      ))}
    </ul>
    {ranked.rationale && <p className="mt-2 text-sm text-neutral-700">{ranked.rationale}</p>}
    <Breakdown breakdown={ranked.breakdown} />

    {onAccept && (
      <Button
        type="button"
        size="sm"
        variant={isRecommended ? 'primary' : 'outline'}
        onClick={onAccept}
        className="mt-3"
        aria-label={`Review and accept the bid from ${ranked.bidder.displayName}`}
      >
        Review & accept
      </Button>
    )}
  </li>
);

const PARTS: [key: keyof ScoreBreakdown, label: string][] = [
  ['price', 'Price'],
  ['completion', 'Work finished'],
  ['rating', 'Star rating'],
  ['experience', 'Experience'],
];

/** Where the score comes from: each part against the most it could earn. */
const Breakdown = ({ breakdown }: { breakdown: ScoreBreakdown }) => (
  <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
    {PARTS.map(([key, label]) => (
      <div key={key}>
        <div className="flex items-baseline justify-between gap-1 text-xs">
          <dt className="text-neutral-600">{label}</dt>
          <dd className="tabular-nums text-neutral-500">
            <span className="font-semibold text-neutral-900">{breakdown[key].toFixed(1)}</span>/{RANKING_WEIGHTS[key]}
          </dd>
        </div>
        <div aria-hidden className="mt-1 h-1.5 overflow-hidden rounded-full bg-emerald-100">
          <div className="h-full rounded-full bg-emerald-600" style={{ width: `${(breakdown[key] / RANKING_WEIGHTS[key]) * 100}%` }} />
        </div>
      </div>
    ))}
  </dl>
);
