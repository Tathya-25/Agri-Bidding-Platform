import { useEffect, useState } from 'react';
import { Clock } from 'lucide-react';
import { formatDistanceToNowStrict } from 'date-fns';
import { cn } from '../../utils/cn';
import { formatDateTime } from '../../utils/format';

const DAY = 24 * 60 * 60 * 1000;

/** The time now, refreshed often enough for a countdown. */
export function useNow(intervalMs = 10_000): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}

/** Bidding countdown. Display only: the server decides whether a bid is in time. */
export const Deadline = ({ closesAt, className }: { closesAt: number; className?: string }) => {
  const now = useNow();
  const left = closesAt - now;
  return (
    <span
      title={`Bidding closes ${formatDateTime(closesAt)}`}
      className={cn(
        'inline-flex items-center gap-1 text-xs font-medium',
        left <= 0 ? 'text-neutral-500' : left < DAY ? 'text-red-600' : 'text-neutral-600',
        className,
      )}
    >
      <Clock className="h-3.5 w-3.5 shrink-0" />
      {left <= 0 ? 'Bidding closed' : `Closes in ${formatDistanceToNowStrict(closesAt)}`}
    </span>
  );
};
