import { cn } from '../../utils/cn';
import type { BidStatus, WorkOrderStatus } from '@/shared/types';

const STYLES: Record<WorkOrderStatus | BidStatus, [label: string, className: string]> = {
  // work orders
  open: ['Open', 'bg-amber-100 text-amber-800'],
  assigned: ['Assigned', 'bg-emerald-100 text-emerald-800'],
  closed: ['Closed', 'bg-sky-100 text-sky-800'],
  cancelled: ['Cancelled', 'bg-neutral-200 text-neutral-700'],
  // bids
  pending: ['Pending', 'bg-amber-100 text-amber-800'],
  accepted: ['Accepted', 'bg-emerald-100 text-emerald-800'],
  rejected: ['Not selected', 'bg-red-100 text-red-800'],
  // both
  expired: ['Expired', 'bg-neutral-200 text-neutral-700'],
};

export const StatusBadge = ({ status, className }: { status: WorkOrderStatus | BidStatus; className?: string }) => {
  const [label, style] = STYLES[status];
  return (
    <span className={cn('inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold', style, className)}>{label}</span>
  );
};
