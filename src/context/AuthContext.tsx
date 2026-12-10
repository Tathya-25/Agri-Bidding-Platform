import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, authApi } from '../services/api';
import type { LoginRequest, MeResponse, PublicUser, RegisterRequest, TermsVersions } from '@/shared/types';

// Session state comes only from the server (httpOnly cookie → GET /api/auth/me).
// The role here is used for UI routing only; every permission is enforced server-side.

interface AuthContextType {
  user: PublicUser | null;
  activeContractCount: number;
  termsVersions: TermsVersions | null;
  loading: boolean;
  login: (body: LoginRequest) => Promise<PublicUser>;
  register: (body: RegisterRequest) => Promise<PublicUser>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | null>(null);

export function useAuth(): AuthContextType {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>.');
  return ctx;
}

/** Where each role lands after signing in. */
export function homePathFor(user: Pick<PublicUser, 'role'>): string {
  return user.role === 'producer' ? '/producer' : '/marketplace';
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [me, setMe] = useState<MeResponse | null>(null);
  const [loading, setLoading] = useState(true);

  // Counts logins and logouts. A refresh that started before one is out of date when it
  // arrives, and must not bring back a user who has just signed out.
  const signIns = useRef(0);

  const refresh = useCallback(async () => {
    const startedAt = signIns.current;
    try {
      const next = await authApi.me();
      if (startedAt !== signIns.current) return;
      // This runs every few seconds: re-render the app only if something changed.
      setMe((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    } catch (err) {
      if (startedAt !== signIns.current) return;
      if (err instanceof ApiError && err.status === 401) {
        setMe(null);
      } else {
        // Server unreachable etc.: keep whatever we had; pages surface their own errors.
        console.error('Failed to load session', err);
      }
    }
  }, []);

  useEffect(() => {
    refresh().finally(() => setLoading(false));
  }, [refresh]);

  const setSession = useCallback((next: MeResponse | null) => {
    signIns.current++;
    setMe(next);
  }, []);

  const login = useCallback(
    async (body: LoginRequest) => {
      const res = await authApi.login(body);
      setSession(res);
      return res.user;
    },
    [setSession],
  );

  const register = useCallback(
    async (body: RegisterRequest) => {
      const res = await authApi.register(body);
      setSession(res);
      return res.user;
    },
    [setSession],
  );

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } finally {
      setSession(null);
    }
  }, [setSession]);

  const value = useMemo<AuthContextType>(
    () => ({
      user: me?.user ?? null,
      activeContractCount: me?.activeContractCount ?? 0,
      termsVersions: me?.termsVersions ?? null,
      loading,
      login,
      register,
      logout,
      refresh,
    }),
    [me, loading, login, register, logout, refresh],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};
