import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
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

  const refresh = useCallback(async () => {
    try {
      setMe(await authApi.me());
    } catch (err) {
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

  const login = useCallback(async (body: LoginRequest) => {
    const res = await authApi.login(body);
    setMe(res);
    return res.user;
  }, []);

  const register = useCallback(async (body: RegisterRequest) => {
    const res = await authApi.register(body);
    setMe(res);
    return res.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } finally {
      setMe(null);
    }
  }, []);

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
