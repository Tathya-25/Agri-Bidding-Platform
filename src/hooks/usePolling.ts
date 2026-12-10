import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { ApiError, errorMessage } from '../services/api';

export const POLL_INTERVAL_MS = 20_000;

interface PollingState<T> {
  /** The last successful result. Kept on errors, and while a changed `load` is still running. */
  data: T | null;
  /** Why the latest attempt failed, or null if it worked. */
  error: string | null;
}

/**
 * Loads data now, every 20 s, and whenever the user returns to the page. Nothing is
 * fetched while the browser tab is hidden. `load` must be memoized (useCallback):
 * a new `load` starts a fresh round.
 */
export function usePolling<T>(load: () => Promise<T>, intervalMs = POLL_INTERVAL_MS) {
  const { refresh: refreshSession } = useAuth();
  const [state, setState] = useState<PollingState<T>>({ data: null, error: null });
  // Only the newest request may update the state, so a slow old response cannot overwrite a newer one.
  const latest = useRef(0);

  const refresh = useCallback(async () => {
    const id = ++latest.current;
    try {
      const data = await load();
      if (id === latest.current) setState({ data, error: null });
    } catch (err) {
      if (id !== latest.current) return;
      setState((prev) => ({ ...prev, error: errorMessage(err) }));
      // Session gone: reloading it clears the user, and the route guard then shows the login page.
      if (err instanceof ApiError && err.status === 401) void refreshSession();
    }
  }, [load, refreshSession]);

  useEffect(() => {
    const refreshIfVisible = () => {
      if (!document.hidden) void refresh();
    };
    void refresh();
    const timer = setInterval(refreshIfVisible, intervalMs);
    window.addEventListener('focus', refreshIfVisible);
    document.addEventListener('visibilitychange', refreshIfVisible);
    return () => {
      latest.current++; // ignore whatever is still in flight
      clearInterval(timer);
      window.removeEventListener('focus', refreshIfVisible);
      document.removeEventListener('visibilitychange', refreshIfVisible);
    };
  }, [refresh, intervalMs]);

  return { ...state, refresh };
}
