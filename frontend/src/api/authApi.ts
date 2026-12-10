import { apiClient, getAccessToken } from './client';
import type {
  AuthResponse,
  GoogleLoginRequest,
  LocalLoginRequest,
  LocalRegisterRequest,
} from '../types/auth';

export const GOOGLE_CLIENT_ID =
  (import.meta.env.VITE_GOOGLE_CLIENT_ID as string) ||
  'your-google-client-id.apps.googleusercontent.com';

const LOGOUT_TIMEOUT_MS = 5000;
let pendingLogoutController: AbortController | null = null;

export function abortPendingLogout(): void {
  if (pendingLogoutController) {
    pendingLogoutController.abort();
    pendingLogoutController = null;
  }
}

export const authApi = {
  async loginWithLocal(data: LocalLoginRequest): Promise<AuthResponse> {
    const response = await apiClient.post<AuthResponse>('/auth/login', data);
    return response.data;
  },

  async requestSignupCode(email: string): Promise<void> {
    await apiClient.post('/auth/signup/request-code', { email });
  },

  async register(data: LocalRegisterRequest): Promise<AuthResponse> {
    const response = await apiClient.post<AuthResponse>('/auth/register', data);
    return response.data;
  },

  async loginWithGoogle(idToken: string): Promise<AuthResponse> {
    const payload: GoogleLoginRequest = { idToken };
    const response = await apiClient.post<AuthResponse>('/auth/google', payload);
    return response.data;
  },

  async refresh(): Promise<AuthResponse> {
    const response = await apiClient.post<AuthResponse>('/auth/refresh');
    return response.data;
  },

  async logout(accessToken?: string | null): Promise<void> {
    if (typeof fetch === 'undefined') {
      return;
    }

    abortPendingLogout();

    const token = accessToken === undefined ? getAccessToken() : accessToken;
    const headers: Record<string, string> = {};
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    pendingLogoutController = controller;
    const timeoutId = controller
      ? setTimeout(() => {
          controller.abort();
        }, LOGOUT_TIMEOUT_MS)
      : null;

    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
        keepalive: true,
        headers,
        signal: controller?.signal,
      });
    } finally {
      if (timeoutId !== null) {
        clearTimeout(timeoutId);
      }
      if (pendingLogoutController === controller) {
        pendingLogoutController = null;
      }
    }
  },
};
