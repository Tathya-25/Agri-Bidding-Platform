import { format, isSameDay } from 'date-fns';

export const formatInr = (amount: number) => `₹${amount.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;

export const formatAcres = (acres: number) => `${acres.toLocaleString('en-IN')} ${acres === 1 ? 'acre' : 'acres'}`;

export const formatDate = (ms: number) => format(ms, 'd MMM yyyy');

export const formatDateTime = (ms: number) => format(ms, 'd MMM yyyy, h:mm a');

export function formatWindow(start: number | null, end: number | null): string {
  if (!start && !end) return 'Not specified';
  if (!start || !end || isSameDay(start, end)) return formatDate((start ?? end)!);
  return `${format(start, 'd MMM')} – ${formatDate(end)}`;
}
