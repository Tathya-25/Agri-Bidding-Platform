// Thin fetch client for the AgriBids server. The server is the only source of
// truth: there are no local fallbacks, and every failure surfaces as an ApiError
// (show `err.message` in a toast).

import type {
  ApiErrorBody,
  DemoAccount,
  LegalPolicy,
  LoginRequest,
  MeResponse,
  PolicyKey,
  RegisterRequest,
} from '@/shared/types';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/** Turns any thrown value into a user-facing message. */
export function errorMessage(err: unknown, fallback = 'Something went wrong.'): string {
  if (err instanceof ApiError) {
    // Zod validation issues: show the first specific message if there is one.
    if (err.code === 'VALIDATION_ERROR' && Array.isArray(err.details) && err.details[0]?.message) {
      return String(err.details[0].message);
    }
    return err.message;
  }
  return err instanceof Error && err.message ? err.message : fallback;
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export async function request<T>(method: Method, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    // Required by the server on every mutating request (CSRF defence).
    'X-Requested-With': 'agribids',
  };
  let payload: BodyInit | undefined;
  if (body instanceof FormData) {
    payload = body;
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }

  let res: Response;
  try {
    res = await fetch(`/api${path}`, { method, headers, body: payload, credentials: 'same-origin' });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'Cannot reach the AgriBids server. Check your Wi-Fi connection and try again.');
  }

  if (res.status === 204) return undefined as T;

  const isJson = res.headers.get('content-type')?.includes('application/json');
  const data: unknown = isJson ? await res.json().catch(() => null) : null;

  if (!res.ok) {
    const err = (data as ApiErrorBody | null)?.error;
    throw new ApiError(
      res.status,
      err?.code ?? 'HTTP_ERROR',
      err?.message ?? `Request failed (${res.status}).`,
      err?.details,
    );
  }
  if (!isJson) throw new ApiError(res.status, 'BAD_RESPONSE', 'Unexpected response from the server.');
  return data as T;
}

export const authApi = {
  me: () => request<MeResponse>('GET', '/auth/me'),
  login: (body: LoginRequest) => request<MeResponse>('POST', '/auth/login', body),
  register: (body: RegisterRequest) => request<MeResponse>('POST', '/auth/register', body),
  logout: () => request<void>('POST', '/auth/logout'),
  /** Throws ApiError 404 unless the server runs with DEMO_MODE=true. */
  demoAccounts: () => request<{ accounts: DemoAccount[] }>('GET', '/auth/demo-accounts'),
};

export const legalApi = {
  get: (key: PolicyKey) => request<LegalPolicy>('GET', `/legal/${key}`),
};
