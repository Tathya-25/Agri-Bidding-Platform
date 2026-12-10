import { useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronRight, FileCheck2, Gavel, Plus } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { usePolling } from '../hooks/usePolling';
import { workOrdersApi } from '../services/api';
import { Deadline } from '../components/orders/Deadline';
import { OrderFacts } from '../components/orders/OrderFacts';
import { OrderImage } from '../components/orders/OrderImage';
import { StatusBadge } from '../components/orders/StatusBadge';
import { Button } from '../components/ui/Button';
import { EmptyState, ErrorBanner, Loading } from '../components/ui/States';
import { Tabs, useTab } from '../components/ui/Tabs';
import type { WorkOrderForOwner } from '@/shared/types';

const TABS = ['open', 'contracts', 'archived'] as const;

export const ProducerDashboard = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [tab, setTab] = useTab(TABS);

  // The contracts tab has no list of its own yet, but still needs the counts.
  const listTab = tab === 'archived' ? 'archived' : 'open';
  const load = useCallback(async () => ({ listTab, ...(await workOrdersApi.mine(listTab)) }), [listTab]);
  const { data, error, refresh } = usePolling(load);
  const counts = data?.counts;

  const list = () => {
    // The previous tab's orders may still be here while the new tab loads.
    if (!data || data.listTab !== listTab) return error ? null : <Loading />;
    if (data.orders.length > 0) {
      return (
        <div className="space-y-4">
          {data.orders.map((order) => (
            <OrderCard key={order.id} order={order} />
          ))}
        </div>
      );
    }
    return tab === 'open' ? (
      <EmptyState title="No open work orders">
        <p className="mb-4">Post a harvesting job and bidders will send you sealed price bids.</p>
        <Button onClick={() => navigate('/producer/orders/new')}>
          <Plus className="mr-2 h-4 w-4" /> New work order
        </Button>
      </EmptyState>
    ) : (
      <EmptyState title="Nothing archived yet">Completed, expired and cancelled orders appear here.</EmptyState>
    );
  };

  return (
    <div className="mx-auto max-w-5xl p-4 sm:p-6 lg:p-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="mb-1 text-2xl font-bold text-neutral-900">Your work orders</h1>
          <p className="text-neutral-500">{user?.orgName || user?.displayName}</p>
        </div>
        <Button onClick={() => navigate('/producer/orders/new')}>
          <Plus className="mr-2 h-4 w-4" /> New work order
        </Button>
      </div>

      <Tabs
        tabs={[
          { key: 'open', label: 'Open', count: counts?.open },
          { key: 'contracts', label: 'Active Contracts', count: counts?.activeContracts },
          { key: 'archived', label: 'Archived', count: counts?.archived },
        ]}
        active={tab}
        onChange={setTab}
      />
      {error && <ErrorBanner message={error} onRetry={refresh} />}
      {tab === 'contracts' ? <ContractsPlaceholder count={counts?.activeContracts} /> : list()}
    </div>
  );
};

/** Until Slice 3 brings the contract list. */
const ContractsPlaceholder = ({ count }: { count: number | undefined }) => (
  <div className="rounded-xl border border-neutral-200 bg-white p-10 text-center shadow-sm">
    <div className="mx-auto mb-3 inline-flex rounded-lg bg-emerald-50 p-3 text-emerald-700">
      <FileCheck2 className="h-6 w-6" />
    </div>
    <h3 className="text-lg font-medium text-neutral-900">
      {count === undefined ? 'Active contracts' : `${count} active ${count === 1 ? 'contract' : 'contracts'}`}
    </h3>
    <p className="mt-2 text-sm text-neutral-500">The contract list and workspace are coming in the next update.</p>
  </div>
);

const OrderCard = ({ order }: { order: WorkOrderForOwner }) => (
  <Link
    to={`/producer/orders/${order.id}`}
    className="flex flex-col overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 sm:flex-row"
  >
    <OrderImage order={order} className="sm:aspect-auto sm:w-56 sm:shrink-0" />
    <div className="flex flex-1 flex-col gap-3 p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <StatusBadge status={order.status} />
          <h2 className="mt-2 text-lg font-bold text-neutral-900">{order.title}</h2>
        </div>
        {order.status === 'open' && <Deadline closesAt={order.biddingClosesAt} className="whitespace-nowrap" />}
      </div>
      <OrderFacts order={order} />
      <div className="mt-auto flex items-center justify-between border-t border-neutral-100 pt-3 text-sm">
        <span className="flex items-center gap-1.5 font-semibold text-neutral-800">
          <Gavel className="h-4 w-4 text-emerald-600" />
          {order.bidCount === 0 ? 'No bids' : `${order.bidCount} sealed ${order.bidCount === 1 ? 'bid' : 'bids'}`}
        </span>
        <span className="flex items-center font-medium text-emerald-700">
          View <ChevronRight className="h-4 w-4" />
        </span>
      </div>
    </div>
  </Link>
);
