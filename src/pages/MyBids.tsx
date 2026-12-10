import { useCallback } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, HardHat, Star } from 'lucide-react';
import { usePolling } from '../hooks/usePolling';
import { bidsApi } from '../services/api';
import { Deadline } from '../components/orders/Deadline';
import { OrderFacts } from '../components/orders/OrderFacts';
import { OrderImage } from '../components/orders/OrderImage';
import { StatusBadge } from '../components/orders/StatusBadge';
import { EmptyState, ErrorBanner, Loading } from '../components/ui/States';
import { Tabs, useTab } from '../components/ui/Tabs';
import { cn } from '../utils/cn';
import { formatDateTime, formatInr } from '../utils/format';
import { OUTCOME_LABELS } from '@/shared/constants';
import type { MyBid, MyBidsTab } from '@/shared/types';

const TABS = ['submitted', 'approved', 'archived'] as const;

const EMPTY: Record<MyBidsTab, { title: string; text: string }> = {
  submitted: { title: 'No bids yet', text: 'Bids you place in the marketplace appear here.' },
  approved: { title: 'No active contracts', text: 'When a Producer accepts your bid, the job appears here.' },
  archived: { title: 'Nothing archived yet', text: 'Bids that were not selected or expired, and finished jobs, appear here.' },
};

export const MyBids = () => {
  const [tab, setTab] = useTab(TABS);
  const load = useCallback(async () => ({ tab, ...(await bidsApi.mine(tab)) }), [tab]);
  const { data, error, refresh } = usePolling(load);
  const counts = data?.counts;

  const list = () => {
    // The previous tab's bids may still be here while the new tab loads.
    if (!data || data.tab !== tab) return error ? null : <Loading />;
    if (data.bids.length === 0) {
      return (
        <EmptyState title={EMPTY[tab].title}>
          {EMPTY[tab].text}{' '}
          <Link to="/marketplace" className="font-semibold text-emerald-700 hover:underline">
            Browse open jobs
          </Link>
        </EmptyState>
      );
    }
    return (
      <div className="space-y-4">
        {data.bids.map((bid) => (
          <BidCard key={bid.id} bid={bid} />
        ))}
      </div>
    );
  };

  return (
    <div className="mx-auto max-w-5xl p-4 sm:p-6 lg:p-8">
      <h1 className="mb-1 text-2xl font-bold text-neutral-900">My bids</h1>
      <p className="mb-6 text-neutral-500">Every bid you have placed, and the jobs you have won.</p>
      <Tabs
        tabs={[
          { key: 'submitted', label: 'Submitted', count: counts?.submitted },
          { key: 'approved', label: 'Approved / Contracts', count: counts?.approved },
          { key: 'archived', label: 'Archived', count: counts?.archived },
        ]}
        active={tab}
        onChange={setTab}
      />
      {error && <ErrorBanner message={error} onRetry={refresh} />}
      {list()}
    </div>
  );
};

const cardClass = 'flex flex-col overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm sm:flex-row';

/** A won bid opens its contract. */
const BidCard = ({ bid }: { bid: MyBid }) =>
  bid.contract ? (
    <Link
      to={`/contracts/${bid.contract.id}`}
      className={cn(cardClass, 'transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500')}
    >
      <BidCardContent bid={bid} />
    </Link>
  ) : (
    <article className={cardClass}>
      <BidCardContent bid={bid} />
    </article>
  );

const BidCardContent = ({ bid }: { bid: MyBid }) => (
  <>
    <OrderImage order={bid.order} className="sm:aspect-auto sm:w-48 sm:shrink-0" />
    <div className="flex flex-1 flex-col gap-3 p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <StatusBadge status={bid.status} />
          <h2 className="mt-2 text-lg font-bold text-neutral-900">{bid.order.title}</h2>
          <p className="text-xs text-neutral-500">
            {bid.order.producer.displayName}
            {bid.order.producer.orgName && ` · ${bid.order.producer.orgName}`}
          </p>
        </div>
        <div className="text-right">
          <p className="text-xs text-neutral-500">Your bid</p>
          <p className="text-xl font-bold text-neutral-900">{formatInr(bid.amountInr)}</p>
        </div>
      </div>
      <OrderFacts order={bid.order} />
      {bid.note && <p className="whitespace-pre-line text-sm text-neutral-600">“{bid.note}”</p>}
      {bid.contract && <ContractLine contract={bid.contract} />}
      <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-neutral-100 pt-3 text-xs text-neutral-500">
        <span>Placed {formatDateTime(bid.createdAt)}</span>
        {bid.status === 'pending' && <Deadline closesAt={bid.order.biddingClosesAt} />}
      </div>
    </div>
  </>
);

const ContractLine = ({ contract }: { contract: NonNullable<MyBid['contract']> }) => (
  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg bg-sky-50 px-4 py-3 text-sm text-sky-900">
    <span className="flex items-center gap-1.5 font-semibold">
      <HardHat className="h-4 w-4" />
      {contract.status === 'active' && 'You are the Contractor'}
      {contract.status === 'submitted_for_review' && 'Proof submitted, waiting for the Producer'}
      {contract.status === 'verified' && `Verified: ${contract.verificationOutcome ? OUTCOME_LABELS[contract.verificationOutcome] : ''}`}
    </span>
    <span>Agreed {formatInr(contract.agreedAmountInr)}</span>
    {contract.rating !== null && (
      <span className="flex items-center gap-1">
        <Star className="h-4 w-4 fill-amber-400 text-amber-400" /> {contract.rating} / 5
      </span>
    )}
    <span className="ml-auto flex items-center font-medium">
      {contract.status === 'active' ? 'Submit your work' : 'Open contract'} <ChevronRight className="h-4 w-4" />
    </span>
  </div>
);
