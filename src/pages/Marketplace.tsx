import { useCallback, useState } from 'react';
import { CheckCircle2, Search } from 'lucide-react';
import { usePolling } from '../hooks/usePolling';
import { workOrdersApi } from '../services/api';
import { BidModal } from '../components/orders/BidModal';
import { Deadline, useNow } from '../components/orders/Deadline';
import { OrderFacts } from '../components/orders/OrderFacts';
import { OrderImage } from '../components/orders/OrderImage';
import { Button } from '../components/ui/Button';
import { EmptyState, ErrorBanner, Loading } from '../components/ui/States';
import { formatDateTime, formatInr } from '../utils/format';
import type { WorkOrderForBidder } from '@/shared/types';

const matches = (order: WorkOrderForBidder, search: string) =>
  [order.title, order.cropType, order.village, order.district, order.state].join(' ').toLowerCase().includes(search.trim().toLowerCase());

export const Marketplace = () => {
  const load = useCallback(() => workOrdersApi.listOpen(), []);
  const { data, error, refresh } = usePolling(load);
  const [search, setSearch] = useState('');
  const [bidOrder, setBidOrder] = useState<WorkOrderForBidder | null>(null);
  const closeModal = useCallback(() => setBidOrder(null), []);

  const visible = data?.orders.filter((o) => matches(o, search)) ?? [];

  return (
    <div className="mx-auto max-w-7xl p-4 sm:p-6 lg:p-8">
      <div className="mb-8 flex flex-col justify-between gap-4 md:flex-row md:items-end">
        <div>
          <h1 className="mb-1 text-2xl font-bold text-neutral-900">Marketplace</h1>
          <p className="text-neutral-500">Open harvesting jobs. Bids are sealed: only the Producer sees yours.</p>
        </div>
        <div className="relative w-full md:w-72">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-5 w-5 text-neutral-400" />
          <input
            type="search"
            aria-label="Search by crop or location"
            placeholder="Search crop or location…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="block h-10 w-full rounded-md border border-neutral-300 bg-white pl-10 pr-3 text-sm placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={refresh} />}
      {!data ? (
        !error && <Loading />
      ) : data.orders.length === 0 ? (
        <EmptyState title="No open work orders">New harvesting jobs appear here automatically.</EmptyState>
      ) : visible.length === 0 ? (
        <EmptyState title="No jobs match your search" />
      ) : (
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {visible.map((order) => (
            <OrderCard key={order.id} order={order} onBid={() => setBidOrder(order)} />
          ))}
        </div>
      )}

      {bidOrder && <BidModal key={bidOrder.id} order={bidOrder} onClose={closeModal} onChanged={refresh} />}
    </div>
  );
};

const OrderCard = ({ order, onBid }: { order: WorkOrderForBidder; onBid: () => void }) => {
  const isClosed = useNow() >= order.biddingClosesAt;
  return (
    <article className="flex h-full flex-col overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm transition-shadow hover:shadow-md">
      <OrderImage order={order} />
      <div className="flex flex-1 flex-col gap-4 p-5">
        <div>
          <h2 className="text-lg font-bold leading-snug text-neutral-900">{order.title}</h2>
          <p className="mt-0.5 text-xs text-neutral-500">
            {order.producer.displayName}
            {order.producer.orgName && ` · ${order.producer.orgName}`}
          </p>
        </div>
        <OrderFacts order={order} />
        {order.description && <p className="line-clamp-2 text-sm text-neutral-600">{order.description}</p>}

        <div className="mt-auto space-y-3 border-t border-neutral-100 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <Deadline closesAt={order.biddingClosesAt} />
            <span className="text-xs text-neutral-500">{formatDateTime(order.biddingClosesAt)}</span>
          </div>
          {order.myBid ? (
            <p className="flex h-10 items-center justify-center gap-2 rounded-md bg-emerald-50 text-sm font-semibold text-emerald-800">
              <CheckCircle2 className="h-4 w-4" /> Your bid: {formatInr(order.myBid.amountInr)}
            </p>
          ) : (
            <Button onClick={onBid} disabled={isClosed} className="w-full">
              {isClosed ? 'Bidding closed' : 'Place bid'}
            </Button>
          )}
        </div>
      </div>
    </article>
  );
};
