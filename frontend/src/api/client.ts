import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios';
import type { AuthUserDto } from '@lifto/shared';

export const API_BASE_URL =
  import.meta.env.VITE_API_URL || 'http://localhost:4000/api/v1';

let inMemoryAccessToken: string | null = null;
let refreshPromise: Promise<{ accessToken: string; user?: AuthUserDto } | null> | null = null;

const authChannel =
  typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('lifto-auth') : null;

export type AuthBroadcastEvent =
  | { type: 'TOKEN_UPDATED'; accessToken: string }
  | { type: 'LOGGED_OUT' };

export function setAccessToken(token: string | null, broadcast = true): void {
  inMemoryAccessToken = token;
  if (broadcast && authChannel) {
    if (token) {
      authChannel.postMessage({ type: 'TOKEN_UPDATED', accessToken: token } satisfies AuthBroadcastEvent);
    } else {
      authChannel.postMessage({ type: 'LOGGED_OUT' } satisfies AuthBroadcastEvent);
    }
  }
}

export function getAccessToken(): string | null {
  return inMemoryAccessToken;
}

export function subscribeAuthBroadcast(listener: (event: AuthBroadcastEvent) => void): () => void {
  if (!authChannel) return () => undefined;
  const handler = (e: MessageEvent<AuthBroadcastEvent>) => {
    if (e.data?.type === 'TOKEN_UPDATED') {
      inMemoryAccessToken = e.data.accessToken;
    } else if (e.data?.type === 'LOGGED_OUT') {
      inMemoryAccessToken = null;
    }
    listener(e.data);
  };
  authChannel.addEventListener('message', handler);
  return () => authChannel.removeEventListener('message', handler);
}

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
  headers: {
    'X-Requested-With': 'lifto-spa',
  },
});

apiClient.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  if (inMemoryAccessToken) {
    config.headers.Authorization = `Bearer ${inMemoryAccessToken}`;
  }
  config.headers['X-Requested-With'] = 'lifto-spa';
  return config;
});

export async function refreshSessionSingleFlight(
  broadcastOnSuccess = true
): Promise<{ accessToken: string; user?: AuthUserDto } | null> {
  if (!refreshPromise) {
    refreshPromise = axios
      .post<{ accessToken: string; user?: AuthUserDto }>(
        `${API_BASE_URL}/auth/refresh`,
        {},
        {
          withCredentials: true,
          headers: { 'X-Requested-With': 'lifto-spa' },
        }
      )
      .then((res) => {
        setAccessToken(res.data.accessToken, broadcastOnSuccess);
        return res.data;
      })
      .catch(() => {
        setAccessToken(null, broadcastOnSuccess);
        return null;
      })
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

apiClient.interceptors.response.use(
  (res) => res,
  async (error: AxiosError<{ error?: { code?: string; message?: string } }>) => {
    const original = error.config as (InternalAxiosRequestConfig & { _retry?: boolean }) | undefined;
    if (
      error.response?.status === 401 &&
      original &&
      !original._retry &&
      !original.url?.includes('/auth/login') &&
      !original.url?.includes('/auth/register') &&
      !original.url?.includes('/auth/refresh')
    ) {
      original._retry = true;
      const refreshed = await refreshSessionSingleFlight(true);
      if (refreshed?.accessToken) {
        original.headers.Authorization = `Bearer ${refreshed.accessToken}`;
        return apiClient(original);
      }
    }
    return Promise.reject(error);
  }
);

export function getApiErrorCode(err: unknown): string | undefined {
  if (axios.isAxiosError(err)) {
    return (err.response?.data as { error?: { code?: string } } | undefined)?.error?.code;
  }
  return undefined;
}

export function getApiErrorMessage(err: unknown, fallback = 'Request failed'): string {
  if (axios.isAxiosError(err)) {
    const apiMsg = (err.response?.data as { error?: { message?: string } } | undefined)?.error?.message;
    if (apiMsg) return apiMsg;
    if (!err.response) return 'Backend API server is unreachable (check backend server URL/port).';
    return err.message || fallback;
  }
  return err instanceof Error ? err.message : fallback;
}
