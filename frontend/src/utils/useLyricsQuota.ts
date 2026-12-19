import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { lyricsApi } from '../api/lyricsApi';
import { useAuthStore } from '../stores/authStore';
import type { LyricsQuotaResponse } from '../types/lyrics';

export const LYRICS_QUOTA_QUERY_KEY = ['lyrics-quota'] as const;

export function formatCountdown(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export interface UseLyricsQuotaResult {
  quota: LyricsQuotaResponse | undefined;
  remainingSeconds: number;
  isExhausted: boolean;
  isLoading: boolean;
  refetchQuota: () => void;
}

/**
 * Tracks remaining lyrics auto-fetch quota and runs a 1-second reset countdown synced from the server.
 */
export function useLyricsQuota(enabled = true): UseLyricsQuotaResult {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const queryClient = useQueryClient();

  const { data, isLoading, refetch, dataUpdatedAt } = useQuery({
    queryKey: LYRICS_QUOTA_QUERY_KEY,
    queryFn: () => lyricsApi.getQuota(),
    enabled: enabled && isAuthenticated,
    staleTime: 10_000,
    refetchOnWindowFocus: true,
  });

  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const baseResetSec = data ? Math.max(0, data.resetAfterSeconds) : 0;

  useEffect(() => {
    if (!data || baseResetSec <= 0) {
      return;
    }

    const timer = window.setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      const elapsedSec = Math.floor(Math.max(0, current - dataUpdatedAt) / 1000);
      if (baseResetSec - elapsedSec <= 0) {
        window.clearInterval(timer);
        void queryClient.invalidateQueries({ queryKey: LYRICS_QUOTA_QUERY_KEY });
      }
    }, 1000);

    return () => {
      window.clearInterval(timer);
    };
  }, [data, baseResetSec, dataUpdatedAt, queryClient]);

  const elapsedSec =
    data && dataUpdatedAt > 0 ? Math.floor(Math.max(0, nowMs - dataUpdatedAt) / 1000) : 0;
  const remainingSeconds = baseResetSec > 0 ? Math.max(0, baseResetSec - elapsedSec) : 0;
  const isExhausted = data != null && data.remaining <= 0 && remainingSeconds > 0;

  return {
    quota: data,
    remainingSeconds,
    isExhausted,
    isLoading,
    refetchQuota: () => {
      void refetch();
    },
  };
}
