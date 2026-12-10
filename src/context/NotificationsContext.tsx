import React, { createContext, useCallback, useContext, useMemo } from 'react';
import { useAuth } from './AuthContext';
import { usePolling } from '../hooks/usePolling';
import { notificationsApi } from '../services/api';

const POLL_INTERVAL_MS = 15_000;

interface NotificationsContextType {
  unreadCount: number;
  /** Re-reads the count now, e.g. after marking something as read. */
  refreshUnread: () => Promise<void>;
}

const NotificationsContext = createContext<NotificationsContextType | null>(null);

export function useNotifications(): NotificationsContextType {
  const ctx = useContext(NotificationsContext);
  if (!ctx) throw new Error('useNotifications must be used inside <NotificationsProvider>.');
  return ctx;
}

/**
 * The app's heartbeat while someone is signed in. Besides the unread count it re-reads
 * the session: winning a bid happens in the Producer's browser, so this is how the
 * winner's "Contractor" badge appears.
 */
export const NotificationsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, refresh: refreshSession } = useAuth();
  const userId = user?.id ?? null;

  const load = useCallback(async () => {
    if (!userId) return { userId, unreadCount: 0 };
    void refreshSession();
    return { userId, unreadCount: (await notificationsApi.unreadCount()).unreadCount };
  }, [userId, refreshSession]);
  const { data, refresh: refreshUnread } = usePolling(load, POLL_INTERVAL_MS);

  // Right after switching accounts, the previous user's count may still be here.
  const unreadCount = data?.userId === userId ? data.unreadCount : 0;
  const value = useMemo(() => ({ unreadCount, refreshUnread }), [unreadCount, refreshUnread]);
  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>;
};
