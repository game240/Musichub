import { playbackApi } from '../../api/playbackApi';
import { userApi } from '../../api/userApi';
import type { UpdatePlaybackStateRequest } from '../../types/playback';
import type { MusicFileDto } from '../../types/music';
import type { RepeatMode } from './types';

const INITIAL_VOLUME_KEY = 'musichub_volume';
const PLAYBACK_SYNC_DEBOUNCE_MS = 2500;
const PLAYBACK_SYNC_INTERVAL_MS = 10_000;
const PAUSE_SYNC_DEDUP_MS = 200;

export const loadSavedVolume = (): number => {
  if (typeof window !== 'undefined') {
    try {
      const saved = window.localStorage.getItem(INITIAL_VOLUME_KEY);
      if (saved !== null) {
        const parsed = parseFloat(saved);
        if (!isNaN(parsed) && parsed >= 0 && parsed <= 1) {
          return parsed;
        }
      }
    } catch {
      return 1;
    }
  }
  return 1;
};

export const saveVolumeLocally = (volume: number): void => {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(INITIAL_VOLUME_KEY, volume.toString());
    } catch {
      // Ignore storage restrictions such as private browsing policies.
    }
  }
};

export interface PlaybackSyncSnapshot {
  currentTrack: MusicFileDto | null;
  queue: MusicFileDto[];
  shuffledQueue: MusicFileDto[];
  queueIndex: number;
  isShuffle: boolean;
  repeatMode: RepeatMode;
  currentTime: number;
  isPlaying: boolean;
}

export interface PlaybackSyncManager {
  markSyncAnchor: () => void;
  flushNow: (options?: { keepalive?: boolean }) => void;
  scheduleSync: () => void;
  maybeFlushPeriodic: () => void;
  flushOnPauseIfDue: () => void;
  flushOnBackgroundOrExit: () => void;
}

export const createPlaybackSyncManager = (deps: {
  getSnapshot: () => PlaybackSyncSnapshot;
  getActiveAudio: () => HTMLAudioElement;
}): PlaybackSyncManager => {
  let playbackDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  let lastPlaybackSyncAt = 0;
  let lastPauseFlushAt = 0;
  let hasPendingPlaybackSync = false;

  const buildPayload = (): UpdatePlaybackStateRequest => {
    const state = deps.getSnapshot();
    const activeAudio = deps.getActiveAudio();
    const activeTimeSec = activeAudio.readyState >= 1 ? activeAudio.currentTime : state.currentTime;
    return {
      currentTrackId: state.currentTrack?.id ?? null,
      queueTrackIds: state.queue.map((t) => t.id),
      shuffledTrackIds: state.shuffledQueue.map((t) => t.id),
      queueIndex: state.queueIndex,
      isShuffle: state.isShuffle,
      repeatMode: state.repeatMode,
      currentPositionMs: Math.max(0, Math.round(activeTimeSec * 1000)),
    };
  };

  const flushNow = (options?: { keepalive?: boolean }) => {
    if (playbackDebounceTimer) {
      clearTimeout(playbackDebounceTimer);
      playbackDebounceTimer = null;
    }
    hasPendingPlaybackSync = false;
    lastPlaybackSyncAt = Date.now();

    if (!userApi.isLoggedIn()) {
      return;
    }

    const payload = buildPayload();
    if (options?.keepalive) {
      playbackApi.flushPlaybackStateKeepalive(payload);
      return;
    }

    playbackApi.updatePlaybackState(payload).catch((err) => {
      console.error('Failed to sync playback state to server:', err);
    });
  };

  return {
    markSyncAnchor: () => {
      lastPlaybackSyncAt = Date.now();
    },

    flushNow,

    scheduleSync: () => {
      if (playbackDebounceTimer) {
        clearTimeout(playbackDebounceTimer);
      }
      hasPendingPlaybackSync = true;
      playbackDebounceTimer = setTimeout(() => {
        playbackDebounceTimer = null;
        flushNow();
      }, PLAYBACK_SYNC_DEBOUNCE_MS);
    },

    maybeFlushPeriodic: () => {
      const state = deps.getSnapshot();
      if (
        userApi.isLoggedIn() &&
        state.currentTrack &&
        Date.now() - lastPlaybackSyncAt >= PLAYBACK_SYNC_INTERVAL_MS
      ) {
        flushNow();
      }
    },

    flushOnPauseIfDue: () => {
      const state = deps.getSnapshot();
      if (state.currentTrack && Date.now() - lastPauseFlushAt > PAUSE_SYNC_DEDUP_MS) {
        lastPauseFlushAt = Date.now();
        flushNow();
      }
    },

    flushOnBackgroundOrExit: () => {
      const state = deps.getSnapshot();
      if (!userApi.isLoggedIn() || !state.currentTrack) {
        return;
      }
      if (state.isPlaying || hasPendingPlaybackSync) {
        flushNow({ keepalive: true });
      }
    },
  };
};
