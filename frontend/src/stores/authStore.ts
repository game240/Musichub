import { create } from 'zustand';
import type { UserDto } from '../types/auth';
import {
  getAccessToken,
  setAccessToken,
  registerLogoutHandler,
  registerTokenRefreshedHandler,
  isRefreshSessionInvalidError,
} from '../api/client';
import { abortPendingLogout, authApi } from '../api/authApi';
import { playbackApi } from '../api/playbackApi';
import { usePlayerStore } from './playerStore';

const SESSION_HINT_KEY = 'musichub_session_hint';

export function hasAuthSessionHint(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  try {
    return localStorage.getItem(SESSION_HINT_KEY) === '1';
  } catch {
    return false;
  }
}

function setAuthSessionHint(active: boolean): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    if (active) {
      localStorage.setItem(SESSION_HINT_KEY, '1');
    } else {
      localStorage.removeItem(SESSION_HINT_KEY);
    }
  } catch {
    // Ignore storage restrictions (e.g. private browsing)
  }
}

interface AuthState {
  user: UserDto | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  setAuth: (user: UserDto, token: string, expiresIn?: number) => void;
  updateStorageUsage: (deltaBytes: number) => void;
  clearAuth: () => void;
  checkAuthSession: (options?: { forceRefresh?: boolean }) => Promise<boolean>;
  logout: () => Promise<void>;
}

let inFlightSessionCheck: Promise<boolean> | null = null;

export const useAuthStore = create<AuthState>((set, get) => {
  // Register interceptor fallback
  registerLogoutHandler(() => {
    setAuthSessionHint(false);
    set({ user: null, isAuthenticated: false, isLoading: false });
  });

  registerTokenRefreshedHandler((response) => {
    setAuthSessionHint(true);
    set({ user: response.user, isAuthenticated: true, isLoading: false });
  });

  return {
    user: null,
    isAuthenticated: false,
    isLoading: hasAuthSessionHint(),

    setAuth: (user: UserDto, token: string, expiresIn?: number) => {
      abortPendingLogout();
      setAccessToken(token, expiresIn);
      setAuthSessionHint(true);
      set({ user, isAuthenticated: true, isLoading: false });
      if (typeof user.volume === 'number') {
        usePlayerStore.getState().initVolumeFromUser(user.volume);
      }
      playbackApi
        .getPlaybackState()
        .then((playback) => {
          usePlayerStore.getState().initPlaybackState(playback);
        })
        .catch(() => {});
    },

    updateStorageUsage: (deltaBytes: number) => {
      const currentUser = get().user;
      if (currentUser) {
        set({
          user: {
            ...currentUser,
            storageUsedBytes: Math.max(0, currentUser.storageUsedBytes + deltaBytes),
          },
        });
      }
    },

    clearAuth: () => {
      setAccessToken(null);
      setAuthSessionHint(false);
      set({ user: null, isAuthenticated: false, isLoading: false });
    },

    checkAuthSession: async (options) => {
      if (inFlightSessionCheck) {
        return inFlightSessionCheck;
      }

      if (!hasAuthSessionHint() && !options?.forceRefresh) {
        setAccessToken(null);
        set({ user: null, isAuthenticated: false, isLoading: false });
        return false;
      }

      inFlightSessionCheck = (async () => {
        try {
          if (!get().isAuthenticated) {
            set({ isLoading: true });
          }
          const response = await authApi.refresh();
          setAccessToken(response.accessToken, response.expiresIn);
          setAuthSessionHint(true);
          set({ user: response.user, isAuthenticated: true, isLoading: false });
          if (typeof response.user.volume === 'number') {
            usePlayerStore.getState().initVolumeFromUser(response.user.volume);
          }
          playbackApi
            .getPlaybackState()
            .then((playback) => {
              usePlayerStore.getState().initPlaybackState(playback);
            })
            .catch(() => {});
          return true;
        } catch (error) {
          if (isRefreshSessionInvalidError(error)) {
            setAccessToken(null);
            setAuthSessionHint(false);
            set({ user: null, isAuthenticated: false, isLoading: false });
          } else {
            set({ isLoading: false });
          }
          return false;
        } finally {
          inFlightSessionCheck = null;
        }
      })();

      return inFlightSessionCheck;
    },

    logout: async () => {
      const accessToken = getAccessToken();
      get().clearAuth();
      void authApi.logout(accessToken).catch(() => {
        // Ignore network errors or aborts on logout
      });
    },
  };
});
