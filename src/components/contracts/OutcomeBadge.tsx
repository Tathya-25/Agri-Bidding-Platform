import { CheckCircle2, CircleDashed, XCircle, type LucideIcon } from 'lucide-react';
import { cn } from '../../utils/cn';
import { OUTCOME_LABELS } from '@/shared/constants';
import type { VerificationOutcome } from '@/shared/types';

const STYLES: Record<VerificationOutcome, [icon: LucideIcon, className: string]> = {
  done: [CheckCircle2, 'bg-emerald-100 text-emerald-800'],
  half_done: [CircleDashed, 'bg-amber-100 text-amber-900'],
  not_done: [XCircle, 'bg-red-100 text-red-800'],
};

/** The Producer's verdict on a verified contract. */
export const OutcomeBadge = ({ outcome, className }: { outcome: VerificationOutcome; className?: string }) => {
  const [Icon, style] = STYLES[outcome];
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold', style, className)}>
      <Icon className="h-3.5 w-3.5" />
      {OUTCOME_LABELS[outcome]}
    </span>
  );
};
