import { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import toast from 'react-hot-toast';
import { ApiError, contractsApi, errorMessage } from '../../services/api';
import { formatDate } from '../../utils/format';
import { Button } from '../ui/Button';
import { Textarea } from '../ui/Field';
import { Modal } from '../ui/Modal';
import { OutcomeBadge } from './OutcomeBadge';
import { StarInput } from './StarRating';
import { MAX_REVIEW_LENGTH, OUTCOME_LABELS } from '@/shared/constants';
import type { ContractDetail, VerificationOutcome } from '@/shared/types';

const MEANINGS: Record<VerificationOutcome, string> = {
  done: 'finished the job.',
  half_done: 'finished only part of the job.',
  not_done: 'did not do the job.',
};

interface VerifyModalProps {
  /** A snapshot, so what is sent matches what the Producer was looking at. */
  contract: ContractDetail;
  outcome: VerificationOutcome;
  onClose: () => void;
  /** The page is out of date: the verdict was saved, or the server said the contract has changed. */
  onChanged: () => void;
}

/** The last step of a verdict: a required rating and review. Also used for a no-show. */
export const VerifyModal = ({ contract, outcome, onClose, onChanged }: VerifyModalProps) => {
  const [rating, setRating] = useState(0);
  const [review, setReview] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const { contractor, order, status } = contract;
  const isNoShow = status === 'active';
  const windowOpenUntil = isNoShow && order.harvestWindowEnd && order.harvestWindowEnd > Date.now() ? order.harvestWindowEnd : null;
  const canSubmit = rating > 0 && review.trim().length > 0 && !isSubmitting;

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setIsSubmitting(true);
    try {
      await contractsApi.verify(contract.id, { outcome, rating, review: review.trim(), expectedStatus: status });
      toast.success(`Marked as ${OUTCOME_LABELS[outcome]}. The contract is complete.`);
      onChanged();
      onClose();
    } catch (err) {
      toast.error(errorMessage(err, 'Could not save your verdict.'));
      if (err instanceof ApiError && err.status === 409) {
        // Proof arrived meanwhile, or it was verified in another tab: look again before deciding.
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
      title={isNoShow ? 'Mark Not Done (No-Show / Incomplete)' : `Verify as ${OUTCOME_LABELS[outcome]}`}
      size="lg"
      footer={
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Go back
          </Button>
          <Button type="button" variant={outcome === 'not_done' ? 'danger' : 'primary'} onClick={handleSubmit} disabled={!canSubmit}>
            {isSubmitting ? 'Saving…' : `Confirm ${OUTCOME_LABELS[outcome]}`}
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        <p className="text-sm text-neutral-700">
          <OutcomeBadge outcome={outcome} className="mr-1.5" />
          <span className="font-semibold">{contractor.displayName}</span> {MEANINGS[outcome]}
          {isNoShow && ' No proof has been submitted.'}
        </p>

        {windowOpenUntil && (
          <p className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              The harvest window runs until <span className="font-semibold">{formatDate(windowOpenUntil)}</span>, so the Contractor may still have
              time. You could ask in the comments first.
            </span>
          </p>
        )}

        <StarInput label="Your rating *" value={rating} onChange={setRating} />
        <Textarea
          label="Your review *"
          value={review}
          onChange={(e) => setReview(e.target.value)}
          maxLength={MAX_REVIEW_LENGTH}
          rows={4}
          placeholder="Quality of the work, punctuality, grain loss…"
        />

        <p className="text-xs text-neutral-500">
          This is final and cannot be undone. The outcome, rating and review count towards {contractor.displayName}'s reputation.
        </p>
      </div>
    </Modal>
  );
};
