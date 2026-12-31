import axios, { type AxiosRequestConfig } from 'axios';
import type { AuthResponse } from '../types/auth';

const PROACTIVE_REFRESH_SKEW_MS = 90_000;
const ACCESS_TOKEN_EXPIRY_BUFFER_MS = 5_000;
const MIN_PROACTIVE_REFRESH_DELAY_MS = 10_000;
const CROSS_TAB_REFRESH_LOCK_NAME = 'musichub-auth-refresh';
const CROSS_TAB_REFRESH_LOCK_KEY = 'musichub_auth_refresh_lock';
const CROSS_TAB_REFRESH_LOCK_TTL_MS = 15_000;
const CROSS_TAB_REFRESH_LOCK_RETRY_MS = 50;
const REFRESH_REQUEST_TIMEOUT_MS = 10_000;

type RefreshLockLease = {
  owner: string;
  expiresAt: number;
};

let currentAccessToken: string | null = null;
let tokenExpiresAtMs: number | null = null;
let proactiveRefreshTimer: ReturnType<typeof setTimeout> | null = null;
let logoutHandler: (() => void) | null = null;
let tokenRefreshedHandler: ((response: AuthResponse) => void) | null = null;
let inFlightRefreshPromise: Promise<AuthResponse> | null = null;

const refreshLockOwner = `${Date.now()}-${Math.random().toString(36).slice(2)}`;

function waitForRefreshLockRetry(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, CROSS_TAB_REFRESH_LOCK_RETRY_MS);
  });
}

function parseRefreshLockLease(value: string | null): RefreshLockLease | null {
  if (!value) {
    return null;
  }

  try {
    const parsed = JSON.parse(value) as Partial<RefreshLockLease>;
    if (typeof parsed.owner !== 'string' || typeof parsed.expiresAt !== 'number') {
      return null;
    }
    return { owner: parsed.owner, expiresAt: parsed.expiresAt };
  } catch {
    return null;
  }
}

async function withLocalStorageRefreshLock<T>(operation: () => Promise<T>): Promise<T> {
  if (typeof window === 'undefined') {
    return operation();
  }

  let storage: Storage;
  try {
    storage = window.localStorage;
  } catch {
    return operation();
  }

  while (true) {
    let acquired = false;
    try {
      const currentLease = parseRefreshLockLease(storage.getItem(CROSS_TAB_REFRESH_LOCK_KEY));
      const now = Date.now();
      if (!currentLease || currentLease.expiresAt <= now) {
        const lease: RefreshLockLease = {
          owner: refreshLockOwner,
          expiresAt: now + CROSS_TAB_REFRESH_LOCK_TTL_MS,
        };
        storage.setItem(CROSS_TAB_REFRESH_LOCK_KEY, JSON.stringify(lease));
        const confirmedLease = parseRefreshLockLease(storage.getItem(CROSS_TAB_REFRESH_LOCK_KEY));

        if (confirmedLease?.owner === refreshLockOwner) {
          acquired = true;
        }
      }
    } catch {
      return operation();
    }

    if (acquired) {
      try {
        return await operation();
      } finally {
        try {
          const latestLease = parseRefreshLockLease(storage.getItem(CROSS_TAB_REFRESH_LOCK_KEY));
          if (latestLease?.owner === refreshLockOwner) {
            storage.removeItem(CROSS_TAB_REFRESH_LOCK_KEY);
          }
        } catch {
          // Ignore storage cleanup failures after the refresh result is settled
        }
      }
    }

    await waitForRefreshLockRetry();
  }
}

async function withCrossTabRefreshLock<T>(operation: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.locks) {
    return navigator.locks.request(CROSS_TAB_REFRESH_LOCK_NAME, operation);
  }

  return withLocalStorageRefreshLock(operation);
}

function isAuthEndpoint(url?: string): boolean {
  if (!url) {
    return false;
  }
  return (
    url.includes('/auth/login') ||
    url.includes('/auth/refresh') ||
    url.includes('/auth/google') ||
    url.includes('/auth/logout')
  );
}

function triggerRefreshIfNearExpiry(): void {
  if (
    currentAccessToken !== null &&
    tokenExpiresAtMs !== null &&
    tokenExpiresAtMs - Date.now() <= PROACTIVE_REFRESH_SKEW_MS
  ) {
    void refreshSessionSingleFlight().catch(() => {
      // Background refresh failure is handled lazily on next foreground API call
    });
  }
}

function clearProactiveRefreshTimer(): void {
  if (proactiveRefreshTimer !== null) {
    clearTimeout(proactiveRefreshTimer);
    proactiveRefreshTimer = null;
  }
}

function scheduleProactiveRefresh(expiresInSeconds?: number): void {
  clearProactiveRefreshTimer();
  if (typeof window === 'undefined' || !expiresInSeconds || expiresInSeconds <= 0) {
    tokenExpiresAtMs = null;
    return;
  }

  const expiresInMs = expiresInSeconds * 1000;
  tokenExpiresAtMs = Date.now() + expiresInMs;
  const delayMs = Math.max(MIN_PROACTIVE_REFRESH_DELAY_MS, expiresInMs - PROACTIVE_REFRESH_SKEW_MS);

  proactiveRefreshTimer = setTimeout(() => {
    proactiveRefreshTimer = null;
    if (!currentAccessToken) {
      return;
    }
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      return;
    }
    void refreshSessionSingleFlight().catch(() => {
      // Background refresh failure is handled lazily on next foreground API call or focus
    });
  }, delayMs);
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      triggerRefreshIfNearExpiry();
    }
  });
}

if (typeof window !== 'undefined') {
  window.addEventListener('focus', () => {
    triggerRefreshIfNearExpiry();
  });
}

export function getAccessToken(): string | null {
  return currentAccessToken;
}

export function setAccessToken(token: string | null, expiresInSeconds?: number): void {
  currentAccessToken = token;
  if (!token) {
    tokenExpiresAtMs = null;
    clearProactiveRefreshTimer();
    return;
  }
  if (typeof expiresInSeconds === 'number') {
    scheduleProactiveRefresh(expiresInSeconds);
  }
}

export function registerLogoutHandler(handler: () => void): void {
  logoutHandler = handler;
}

export function registerTokenRefreshedHandler(handler: (response: AuthResponse) => void): void {
  tokenRefreshedHandler = handler;
}

export function isRefreshSessionInvalidError(error: unknown): boolean {
  return axios.isAxiosError(error) && error.response?.status === 401;
}

export function refreshSessionSingleFlight(): Promise<AuthResponse> {
  if (inFlightRefreshPromise) {
    return inFlightRefreshPromise;
  }

  inFlightRefreshPromise = withCrossTabRefreshLock(() =>
    axios
      .post<AuthResponse>(
        '/api/auth/refresh',
        {},
        {
          withCredentials: true,
          timeout: REFRESH_REQUEST_TIMEOUT_MS,
        },
      )
      .then((refreshResponse) => {
        const data = refreshResponse.data;
        setAccessToken(data.accessToken, data.expiresIn);
        tokenRefreshedHandler?.(data);
        return data;
      }),
  ).finally(() => {
    inFlightRefreshPromise = null;
  });

  return inFlightRefreshPromise;
}

export const apiClient = axios.create({
  baseURL: '/api',
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Request Interceptor: Refresh expired token before sending to avoid 401 -> refresh -> retry waterfall
apiClient.interceptors.request.use(
  async (config) => {
    if (!isAuthEndpoint(config.url) && currentAccessToken && tokenExpiresAtMs !== null) {
      const remainingMs = tokenExpiresAtMs - Date.now();
      if (remainingMs <= ACCESS_TOKEN_EXPIRY_BUFFER_MS) {
        try {
          const refreshData = await refreshSessionSingleFlight();
          config.headers.Authorization = `Bearer ${refreshData.accessToken}`;
          return config;
        } catch (refreshError) {
          if (isRefreshSessionInvalidError(refreshError)) {
            setAccessToken(null);
            logoutHandler?.();
          }
          return Promise.reject(refreshError);
        }
      }
      if (remainingMs <= PROACTIVE_REFRESH_SKEW_MS) {
        void refreshSessionSingleFlight().catch(() => {});
      }
    }

    if (currentAccessToken) {
      config.headers.Authorization = `Bearer ${currentAccessToken}`;
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  },
);

// Response Interceptor: Refresh token on 401 using shared single-flight refresh
apiClient.interceptors.response.use(
  (response) => {
    return response;
  },
  async (error) => {
    const originalRequest = error.config as AxiosRequestConfig & { _retry?: boolean };

    // Ignore 401 on auth endpoints to prevent loops
    if (!originalRequest || isAuthEndpoint(originalRequest.url)) {
      return Promise.reject(error);
    }

    if (error.response?.status === 401 && !originalRequest._retry) {
      originalRequest._retry = true;

      try {
        const refreshData = await refreshSessionSingleFlight();
        if (originalRequest.headers) {
          originalRequest.headers.Authorization = `Bearer ${refreshData.accessToken}`;
        }
        return apiClient(originalRequest);
      } catch (refreshError) {
        if (isRefreshSessionInvalidError(refreshError)) {
          setAccessToken(null);
          logoutHandler?.();
        }
        return Promise.reject(refreshError);
      }
    }

    return Promise.reject(error);
  },
);
