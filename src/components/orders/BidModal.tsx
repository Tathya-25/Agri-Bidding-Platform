import React, { useId, useState } from 'react';
import { Lock } from 'lucide-react';
import toast from 'react-hot-toast';
import { ApiError, errorMessage, workOrdersApi } from '../../services/api';
import { formatDateTime, formatInr } from '../../utils/format';
import { TermsConsent } from '../legal/TermsConsent';
import { Button } from '../ui/Button';
import { Textarea } from '../ui/Field';
import { Modal } from '../ui/Modal';
import { OrderFacts } from './OrderFacts';
import { MAX_BID_INR } from '@/shared/constants';
import type { WorkOrderForBidder } from '@/shared/types';

/** Whole rupees, allowing "42,000" and spaces. Null if it is not a valid bid amount. */
function parseRupees(text: string): number | null {
  const digits = text.replace(/[,\s]/g, '');
  if (!/^\d{1,12}$/.test(digits)) return null;
  const amount = Number(digits);
  return amount > 0 && amount <= MAX_BID_INR ? amount : null;
}

interface BidModalProps {
  /** A snapshot: polling the list behind the modal does not touch it. Render with `key={order.id}`. */
  order: WorkOrderForBidder;
  onClose: () => void;
  /** The list is out of date: a bid was placed, or the server said the order has changed. */
  onChanged: () => void;
}

export const BidModal: React.FC<BidModalProps> = ({ order, onClose, onChanged }) => {
  const amountId = useId();
  const [amountText, setAmountText] = useState('');
  const [note, setNote] = useState('');
  const [termsVersion, setTermsVersion] = useState<string | null>(null);
  const [termsKey, setTermsKey] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const amount = parseRupees(amountText);
  const showAmountError = amountText.trim().length > 0 && amount === null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (amount === null || !termsVersion || isSubmitting) return;
    setIsSubmitting(true);
    try {
      await workOrdersApi.placeBid(order.id, { amountInr: amount, note: note.trim() || undefined, termsVersion });
      toast.success(`Bid of ${formatInr(amount)} submitted.`);
      onChanged();
      onClose();
    } catch (err) {
      toast.error(errorMessage(err, 'Could not place your bid.'));
      if (err instanceof ApiError && err.code === 'TERMS_VERSION_MISMATCH') {
        setTermsVersion(null);
        setTermsKey((k) => k + 1);
      } else if (err instanceof ApiError && err.status === 409) {
        // Closed, assigned, or already bid on: there is nothing left to submit here.
        onChanged();
        onClose();
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} title="Place a sealed bid" size="lg">
      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-4">
          <p className="font-bold text-neutral-900">{order.title}</p>
          <p className="mb-3 text-xs text-neutral-500">
            {order.producer.displayName}
            {order.producer.orgName && ` · ${order.producer.orgName}`} · bidding closes {formatDateTime(order.biddingClosesAt)}
          </p>
          <OrderFacts order={order} showNote />
          {order.description && <p className="mt-3 whitespace-pre-line text-sm text-neutral-700">{order.description}</p>}
        </div>

        <div>
          <label htmlFor={amountId} className="mb-1 block text-sm font-medium text-neutral-700">
            Your bid for the whole job (₹) *
          </label>
          <div className="relative">
            <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-neutral-500">₹</span>
            <input
              id={amountId}
              type="text"
              inputMode="numeric"
              autoFocus
              required
              value={amountText}
              onChange={(e) => setAmountText(e.target.value)}
              placeholder="e.g. 42,000"
              aria-invalid={showAmountError}
              className="block h-10 w-full rounded-md border border-neutral-300 bg-white pl-8 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 aria-invalid:border-red-500"
            />
          </div>
          {showAmountError ? (
            <p className="mt-1 text-sm text-red-600">Enter whole rupees, from ₹1 to {formatInr(MAX_BID_INR)}.</p>
          ) : (
            amount !== null && (
              <p className="mt-1 text-sm text-neutral-500">
                {formatInr(amount)} in total, about {formatInr(Math.round(amount / order.areaAcres))} per acre.
              </p>
            )
          )}
        </div>

        <Textarea
          label="Note to the Producer (optional)"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={500}
          rows={2}
          placeholder="Machinery, crew, when you can start…"
        />

        <TermsConsent key={termsKey} policyKey="bidder_terms" value={termsVersion} onChange={setTermsVersion}>
          If my bid is accepted, I will do this job at this price.
        </TermsConsent>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="flex items-center gap-1.5 text-xs text-neutral-500">
            <Lock className="h-3.5 w-3.5" /> Only the Producer sees your bid. You can bid once.
          </p>
          <div className="ml-auto flex gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={amount === null || !termsVersion || isSubmitting}>
              {isSubmitting ? 'Submitting…' : 'Submit bid'}
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  );
};
