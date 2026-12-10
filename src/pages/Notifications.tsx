import { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, CalendarX2, CheckCheck, ClipboardCheck, Gavel, HardHat, MessageSquare, XCircle, type LucideIcon } from 'lucide-react';
import { formatDistanceToNowStrict } from 'date-fns';
import toast from 'react-hot-toast';
import { useNotifications } from '../context/NotificationsContext';
import { usePolling } from '../hooks/usePolling';
import { errorMessage, notificationsApi } from '../services/api';
import { Button } from '../components/ui/Button';
import { EmptyState, ErrorBanner, Loading } from '../components/ui/States';
import { cn } from '../utils/cn';
import { formatDateTime } from '../utils/format';
import type { AppNotification, NotificationType } from '@/shared/types';

const ICONS: Record<NotificationType, [icon: LucideIcon, className: string]> = {
  bid_placed: [Gavel, 'bg-emerald-100 text-emerald-700'],
  bid_accepted: [HardHat, 'bg-sky-100 text-sky-800'],
  bid_rejected: [XCircle, 'bg-red-100 text-red-700'],
  bid_expired: [CalendarX2, 'bg-neutral-200 text-neutral-600'],
  order_cancelled: [XCircle, 'bg-neutral-200 text-neutral-600'],
  order_expired: [CalendarX2, 'bg-neutral-200 text-neutral-600'],
  submission: [ClipboardCheck, 'bg-amber-100 text-amber-800'],
  verified: [ClipboardCheck, 'bg-emerald-100 text-emerald-700'],
  comment: [MessageSquare, 'bg-sky-100 text-sky-800'],
};

export const Notifications = () => {
  const { refreshUnread } = useNotifications();
  const load = useCallback(() => notificationsApi.list(), []);
  const { data, error, refresh } = usePolling(load);
  const [isMarkingAll, setIsMarkingAll] = useState(false);

  const markRead = async (id: string) => {
    try {
      await notificationsApi.markRead(id);
    } catch (err) {
      toast.error(errorMessage(err, 'Could not mark the notification as read.'));
    }
    // The bell outlives this page: the click may also have opened another one.
    await Promise.all([refreshUnread(), refresh()]);
  };

  const markAllRead = async () => {
    setIsMarkingAll(true);
    try {
      await notificationsApi.markAllRead();
    } catch (err) {
      toast.error(errorMessage(err, 'Could not mark the notifications as read.'));
    }
    await Promise.all([refreshUnread(), refresh()]);
    setIsMarkingAll(false);
  };

  return (
    <div className="mx-auto max-w-3xl p-4 sm:p-6 lg:p-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-neutral-900">Notifications</h1>
        {data && data.unreadCount > 0 && (
          <Button type="button" variant="outline" size="sm" onClick={markAllRead} disabled={isMarkingAll}>
            <CheckCheck className="mr-1.5 h-4 w-4" /> Mark all as read
          </Button>
        )}
      </div>
      {error && <ErrorBanner message={error} onRetry={refresh} />}
      {!data ? (
        !error && <Loading />
      ) : data.notifications.length === 0 ? (
        <EmptyState title="No notifications yet">News about your bids, work orders and contracts appears here.</EmptyState>
      ) : (
        <ul className="divide-y divide-neutral-100 overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm">
          {data.notifications.map((n) => (
            <li key={n.id}>
              <NotificationRow notification={n} onRead={() => void markRead(n.id)} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

const NotificationRow = ({ notification: n, onRead }: { notification: AppNotification; onRead: () => void }) => {
  const [Icon, iconClass] = ICONS[n.type] ?? [Bell, 'bg-neutral-200 text-neutral-600'];
  const handleClick = () => {
    if (!n.isRead) onRead();
  };
  const className = cn(
    'flex w-full items-start gap-4 px-4 py-4 text-left transition-colors hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-500 sm:px-5',
    !n.isRead && 'bg-emerald-50/60 hover:bg-emerald-50',
  );
  const content = (
    <>
      <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-full', iconClass)}>
        <Icon className="h-4.5 w-4.5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className={cn('block text-sm text-neutral-900', n.isRead ? 'font-medium' : 'font-bold')}>
          {n.title}
          {!n.isRead && <span className="sr-only"> (unread)</span>}
        </span>
        {n.body && <span className="mt-0.5 block text-sm text-neutral-600">{n.body}</span>}
        <span className="mt-1 block text-xs text-neutral-500" title={formatDateTime(n.createdAt)}>
          {formatDistanceToNowStrict(n.createdAt, { addSuffix: true })}
        </span>
      </span>
      {!n.isRead && <span aria-hidden className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-600" />}
    </>
  );
  return n.link ? (
    <Link to={n.link} onClick={handleClick} className={className}>
      {content}
    </Link>
  ) : (
    <button type="button" onClick={handleClick} className={className}>
      {content}
    </button>
  );
};
