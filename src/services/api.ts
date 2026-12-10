// Thin fetch client for the AgriBids server. The server is the only source of
// truth: there are no local fallbacks, and every failure surfaces as an ApiError
// (show `err.message` in a toast).

import type {
  AcceptBidRequest,
  AiRanking,
  ApiErrorBody,
  BidForOwner,
  ContractComment,
  ContractDetail,
  ContractsResponse,
  ContractSummary,
  ContractTab,
  DemoAccount,
  LegalPolicy,
  LoginRequest,
  MeResponse,
  MyBidsResponse,
  MyBidsTab,
  MyBidSummary,
  MyOrdersResponse,
  NotificationsResponse,
  PlaceBidRequest,
  PolicyKey,
  ProducerOrderTab,
  RegisterRequest,
  UnreadCountResponse,
  VerifyContractRequest,
  WorkOrderDetail,
  WorkOrderForBidder,
  WorkOrderForOwner,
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

export const workOrdersApi = {
  /** The marketplace. */
  listOpen: () => request<{ orders: WorkOrderForBidder[] }>('GET', '/work-orders?tab=open'),
  /** The producer's own orders. */
  mine: (tab: ProducerOrderTab) => request<MyOrdersResponse>('GET', `/work-orders/mine?tab=${tab}`),
  get: (id: string) => request<{ order: WorkOrderDetail }>('GET', `/work-orders/${encodeURIComponent(id)}`),
  /** Multipart form, with an optional `image` file. */
  create: (form: FormData) => request<{ order: WorkOrderForOwner }>('POST', '/work-orders', form),
  cancel: (id: string) => request<{ order: WorkOrderForOwner }>('POST', `/work-orders/${encodeURIComponent(id)}/cancel`),
  /** All bids on an order: its owner only. */
  bids: (id: string) => request<{ bids: BidForOwner[] }>('GET', `/work-orders/${encodeURIComponent(id)}/bids`),
  placeBid: (id: string, body: PlaceBidRequest) =>
    request<{ bid: MyBidSummary }>('POST', `/work-orders/${encodeURIComponent(id)}/bids`, body),
  /** Its owner only. Advice on which bid to accept; can take several seconds. */
  aiRanking: (id: string) => request<{ ranking: AiRanking }>('POST', `/work-orders/${encodeURIComponent(id)}/ai-ranking`),
  /** Its owner only. Creates the contract. */
  accept: (id: string, body: AcceptBidRequest) =>
    request<{ contract: ContractSummary }>('POST', `/work-orders/${encodeURIComponent(id)}/accept`, body),
};

export const bidsApi = {
  /** The bidder's own bids. */
  mine: (tab: MyBidsTab) => request<MyBidsResponse>('GET', `/bids/mine?tab=${tab}`),
};

export const contractsApi = {
  /** The user's contracts, as Producer or as Contractor. */
  list: (tab: ContractTab) => request<ContractsResponse>('GET', `/contracts?tab=${tab}`),
  // The rest is for the contract's two parties only.
  get: (id: string) => request<{ contract: ContractDetail }>('GET', `/contracts/${encodeURIComponent(id)}`),
  /** Its Contractor only, once. Multipart form: `photos` (1–5 files) and an optional `note`. */
  submitProof: (id: string, form: FormData) =>
    request<{ contract: ContractDetail }>('POST', `/contracts/${encodeURIComponent(id)}/submission`, form),
  /** Its Producer only, once. */
  verify: (id: string, body: VerifyContractRequest) =>
    request<{ contract: ContractDetail }>('POST', `/contracts/${encodeURIComponent(id)}/verify`, body),
  comments: (id: string) => request<{ comments: ContractComment[] }>('GET', `/contracts/${encodeURIComponent(id)}/comments`),
  addComment: (id: string, body: string) =>
    request<{ comment: ContractComment }>('POST', `/contracts/${encodeURIComponent(id)}/comments`, { body }),
};

/** The user's own notifications. */
export const notificationsApi = {
  list: () => request<NotificationsResponse>('GET', '/notifications'),
  unreadCount: () => request<UnreadCountResponse>('GET', '/notifications/unread-count'),
  markRead: (id: string) => request<UnreadCountResponse>('POST', `/notifications/${encodeURIComponent(id)}/read`),
  markAllRead: () => request<UnreadCountResponse>('POST', '/notifications/read-all'),
};
