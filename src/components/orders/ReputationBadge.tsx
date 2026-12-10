import { Star } from 'lucide-react';
import type { ReputationSummary } from '@/shared/types';

/** A bidder's track record on past contracts. */
export const ReputationBadge = ({ reputation: r }: { reputation: ReputationSummary }) => {
  const outcomes: [label: string, count: number, className: string][] = [
    ['Done', r.done, 'bg-emerald-100 text-emerald-800'],
    ['Half Done', r.halfDone, 'bg-amber-100 text-amber-800'],
    ['Not Done', r.notDone, 'bg-red-100 text-red-800'],
  ];
  const jobs = outcomes.filter(([, count]) => count > 0);
  if (jobs.length === 0 && r.reviewCount === 0) {
    return <span className="rounded-full bg-neutral-100 px-2.5 py-0.5 text-xs font-medium text-neutral-600">New bidder, no past jobs</span>;
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      {r.avgRating !== null && (
        <span className="inline-flex items-center gap-1 font-semibold text-neutral-800">
          <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
          {r.avgRating.toFixed(1)}
          <span className="font-normal text-neutral-500">
            ({r.reviewCount} {r.reviewCount === 1 ? 'review' : 'reviews'})
          </span>
        </span>
      )}
      {jobs.map(([label, count, className]) => (
        <span key={label} className={`rounded-full px-2 py-0.5 font-medium ${className}`}>
          {count} {label}
        </span>
      ))}
    </div>
  );
};
