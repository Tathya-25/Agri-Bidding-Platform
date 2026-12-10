import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { ApiError, errorMessage, workOrdersApi } from '../../services/api';
import { formatInr } from '../../utils/format';
import { TermsConsent } from '../legal/TermsConsent';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { ReputationBadge } from './ReputationBadge';
import type { BidForOwner, WorkOrderForOwner } from '@/shared/types';

interface AcceptBidModalProps {
  order: WorkOrderForOwner;
  /** A snapshot, like the order: polling the page behind the modal does not touch it. Render with `key={bid.id}`. */
  bid: BidForOwner;
  /** Other pending bids, which accepting this one rejects. */
  otherBids: number;
  onClose: () => void;
  /** The page is out of date: the bid was accepted, or the server said the order has changed. */
  onChanged: () => void;
}

export const AcceptBidModal: React.FC<AcceptBidModalProps> = ({ order, bid, otherBids, onClose, onChanged }) => {
  const [termsVersion, setTermsVersion] = useState<string | null>(null);
  const [termsKey, setTermsKey] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { bidder } = bid;

  const handleAccept = async () => {
    if (!termsVersion || isSubmitting) return;
    setIsSubmitting(true);
    try {
      await workOrdersApi.accept(order.id, { bidId: bid.id, termsVersion });
      toast.success(`${bidder.displayName} is now your Contractor.`);
      onChanged();
      onClose();
    } catch (err) {
      toast.error(errorMessage(err, 'Could not accept this bid.'));
      if (err instanceof ApiError && err.code === 'TERMS_VERSION_MISMATCH') {
        setTermsVersion(null);
        setTermsKey((k) => k + 1);
      } else if (err instanceof ApiError && err.status === 409) {
        // Expired, cancelled, or already accepted in another tab: nothing left to accept here.
        onChanged();
        onClose();
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Accept this bid?"
      size="lg"
      footer={
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Not yet
          </Button>
          <Button type="button" onClick={handleAccept} disabled={!termsVersion || isSubmitting}>
            {isSubmitting ? 'Accepting…' : `Accept ${formatInr(bid.amountInr)}`}
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs text-neutral-500">Contractor</p>
              <p className="text-lg font-bold text-neutral-900">{bidder.displayName}</p>
              {bidder.orgName && <p className="text-sm text-neutral-500">{bidder.orgName}</p>}
            </div>
            <div className="text-right">
              <p className="text-xs text-neutral-500">Agreed amount</p>
              <p className="text-2xl font-bold text-neutral-900">{formatInr(bid.amountInr)}</p>
              <p className="text-xs text-neutral-500">about {formatInr(Math.round(bid.amountInr / order.areaAcres))} per acre</p>
            </div>
          </div>
          <div className="mt-3">
            <ReputationBadge reputation={bid.reputation} />
          </div>
          {bid.note && <p className="mt-3 whitespace-pre-line text-sm text-neutral-700">“{bid.note}”</p>}
          <p className="mt-3 border-t border-neutral-200 pt-3 text-sm text-neutral-700">
            For <span className="font-semibold">{order.title}</span>
          </p>
        </div>

        <p className="text-sm text-neutral-700">
          {bidder.displayName} becomes the Contractor for this job
          {otherBids > 0 && `, and the other ${otherBids === 1 ? 'bid is' : `${otherBids} bids are`} declined`}. This cannot be undone.
        </p>

        <TermsConsent key={termsKey} policyKey="producer_terms" value={termsVersion} onChange={setTermsVersion}>
          I accept this bid and will pay the Contractor directly, outside AgriBids.
        </TermsConsent>
      </div>
    </Modal>
  );
};
