import React, { useCallback, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, HardHat, Lock, XCircle } from 'lucide-react';
import { formatDistanceToNowStrict } from 'date-fns';
import toast from 'react-hot-toast';
import { usePolling } from '../hooks/usePolling';
import { errorMessage, workOrdersApi } from '../services/api';
import { AcceptBidModal } from '../components/orders/AcceptBidModal';
import { AiAssistPanel } from '../components/orders/AiAssistPanel';
import { Deadline, useNow } from '../components/orders/Deadline';
import { OrderFacts } from '../components/orders/OrderFacts';
import { OrderImage } from '../components/orders/OrderImage';
import { ReputationBadge } from '../components/orders/ReputationBadge';
import { StatusBadge } from '../components/orders/StatusBadge';
import { Button } from '../components/ui/Button';
import { Modal } from '../components/ui/Modal';
import { EmptyState, ErrorBanner, Loading } from '../components/ui/States';
import { cn } from '../utils/cn';
import { formatDateTime, formatInr } from '../utils/format';
import type { BidForOwner, WorkOrderForOwner } from '@/shared/types';

export const ProducerOrderDetail = () => {
  const { id = '' } = useParams();
  const load = useCallback(async () => {
    const [{ order }, { bids }] = await Promise.all([workOrdersApi.get(id), workOrdersApi.bids(id)]);
    return { order, bids };
  }, [id]);
  const { data, error, refresh } = usePolling(load);
  const [accepting, setAccepting] = useState<{ order: WorkOrderForOwner; bid: BidForOwner; otherBids: number } | null>(null);
  const closeModal = useCallback(() => setAccepting(null), []);
  const now = useNow();

  const order = data?.order.viewer === 'owner' ? data.order : null;
  const canAccept = order?.status === 'open' && now < order.biddingClosesAt;
  const startAccepting = (bid: BidForOwner) => order && setAccepting({ order, bid, otherBids: pendingBids - 1 });
  const pendingBids = data?.bids.filter((b) => b.status === 'pending').length ?? 0;
  const acceptedBid = data?.bids.find((b) => b.status === 'accepted');

  return (
    <div className="mx-auto max-w-5xl p-4 sm:p-6 lg:p-8">
      <Link to="/producer" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-neutral-500 hover:text-neutral-800">
        <ArrowLeft className="h-4 w-4" /> Your work orders
      </Link>
      {error && <ErrorBanner message={error} onRetry={refresh} />}
      {!data && !error && <Loading />}
      {data && (
        <div className="grid gap-6 lg:grid-cols-5">
          <section className="h-fit overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm lg:col-span-2">
            <OrderImage order={data.order} />
            <div className="space-y-4 p-5">
              <div className="flex items-center justify-between gap-3">
                <StatusBadge status={data.order.status} />
                {data.order.status === 'open' && <Deadline closesAt={data.order.biddingClosesAt} />}
              </div>
              <h1 className="text-xl font-bold text-neutral-900">{data.order.title}</h1>
              <OrderFacts order={data.order} showNote />
              {data.order.description && <p className="whitespace-pre-line text-sm text-neutral-700">{data.order.description}</p>}
              <p className="border-t border-neutral-100 pt-3 text-xs text-neutral-500">
                Posted {formatDateTime(data.order.createdAt)}
                <br />
                Bidding {data.order.biddingClosesAt > Date.now() ? 'closes' : 'deadline was'} {formatDateTime(data.order.biddingClosesAt)}
              </p>
              {data.order.status === 'open' && <CancelOrder orderId={id} bidCount={data.bids.length} onDone={refresh} />}
            </div>
          </section>

          <section className="lg:col-span-3">
            {order?.status === 'open' && (
              <AiAssistPanel
                key={order.id}
                orderId={order.id}
                bids={data.bids}
                canAccept={canAccept}
                onAccept={startAccepting}
                onChanged={refresh}
              />
            )}
            <h2 className="mb-1 text-lg font-bold text-neutral-900">
              Sealed bids{data.bids.length > 0 && ` (${data.bids.length})`}
            </h2>
            <p className="mb-4 flex items-center gap-1.5 text-sm text-neutral-500">
              <Lock className="h-3.5 w-3.5" /> Only you can see these. Bidders never see each other's.
            </p>
            {order && acceptedBid && <AcceptedBanner order={order} bid={acceptedBid} />}
            {data.bids.length === 0 ? (
              <EmptyState title={data.order.status === 'open' ? 'No bids yet' : 'No bids were placed'}>
                {data.order.status === 'open' && 'New bids appear here automatically.'}
              </EmptyState>
            ) : (
              <div className="space-y-3">
                {data.bids.map((bid, i) => (
                  <BidCard
                    key={bid.id}
                    bid={bid}
                    isLowest={i === 0 && data.bids.length > 1}
                    onAccept={canAccept && bid.status === 'pending' ? () => startAccepting(bid) : undefined}
                  />
                ))}
              </div>
            )}
          </section>
        </div>
      )}
      {accepting && <AcceptBidModal key={accepting.bid.id} {...accepting} onClose={closeModal} onChanged={refresh} />}
    </div>
  );
};

const AcceptedBanner = ({ order, bid }: { order: WorkOrderForOwner; bid: BidForOwner }) => (
  <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-200 bg-sky-50 px-5 py-4 text-sky-900">
    <p className="flex items-center gap-2 text-sm">
      <HardHat className="h-5 w-5 shrink-0" />
      <span>
        <span className="font-bold">{bid.bidder.displayName}</span> is the Contractor, for {formatInr(bid.amountInr)}.
      </span>
    </p>
    {order.status === 'assigned' && (
      <Link to="/producer?tab=contracts" className="text-sm font-semibold text-sky-800 underline underline-offset-2 hover:text-sky-950">
        Active contracts
      </Link>
    )}
  </div>
);

interface BidCardProps {
  bid: BidForOwner;
  isLowest: boolean;
  /** Set only while this bid can be accepted. */
  onAccept?: () => void;
}

const BidCard: React.FC<BidCardProps> = ({ bid, isLowest, onAccept }) => (
  <article className={cn('rounded-xl border border-neutral-200 bg-white p-5 shadow-sm', bid.status === 'accepted' && 'border-emerald-500')}>
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <p className="font-bold text-neutral-900">{bid.bidder.displayName}</p>
        {bid.bidder.orgName && <p className="text-sm text-neutral-500">{bid.bidder.orgName}</p>}
      </div>
      <div className="text-right">
        <p className="text-xl font-bold text-neutral-900">{formatInr(bid.amountInr)}</p>
        {isLowest && <p className="text-xs font-semibold text-emerald-700">Lowest bid</p>}
      </div>
    </div>
    <div className="mt-3">
      <ReputationBadge reputation={bid.reputation} />
    </div>
    {bid.note && <p className="mt-3 whitespace-pre-line text-sm text-neutral-700">“{bid.note}”</p>}
    <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-neutral-100 pt-3 text-xs text-neutral-500">
      <span className="flex flex-wrap items-center gap-2">
        <StatusBadge status={bid.status} /> Placed {formatDistanceToNowStrict(bid.createdAt, { addSuffix: true })}
      </span>
      {onAccept && (
        <Button type="button" size="sm" onClick={onAccept} aria-label={`Accept the bid from ${bid.bidder.displayName}`}>
          Accept bid
        </Button>
      )}
    </div>
  </article>
);

const CancelOrder = ({ orderId, bidCount, onDone }: { orderId: string; bidCount: number; onDone: () => void }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);

  const handleCancel = async () => {
    setIsCancelling(true);
    try {
      await workOrdersApi.cancel(orderId);
      toast.success('Work order cancelled.');
    } catch (err) {
      toast.error(errorMessage(err, 'Could not cancel the work order.'));
    } finally {
      setIsCancelling(false);
      setIsOpen(false);
      onDone();
    }
  };

  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={() => setIsOpen(true)} className="w-full text-red-700 hover:bg-red-50">
        <XCircle className="mr-1.5 h-4 w-4" /> Cancel this order
      </Button>
      <Modal
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        title="Cancel this work order?"
        footer={
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setIsOpen(false)}>
              Keep it open
            </Button>
            <Button type="button" variant="danger" onClick={handleCancel} disabled={isCancelling}>
              {isCancelling ? 'Cancelling…' : 'Cancel order'}
            </Button>
          </div>
        }
      >
        <p className="text-sm text-neutral-700">
          Bidders will no longer see it
          {bidCount > 0 && `, and ${bidCount === 1 ? 'the bid on it' : `all ${bidCount} bids on it`} will be rejected`}. This cannot be undone.
        </p>
      </Modal>
    </>
  );
};
