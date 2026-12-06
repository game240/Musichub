import { create } from 'zustand';
import type { MusicFileDto, PlayUrlResult } from '../types/music';
import type { PlaybackStateDto } from '../types/playback';
import { musicApi } from '../api/musicApi';
import { userApi } from '../api/userApi';
import { playbackApi } from '../api/playbackApi';
import { createPlayerAudioEngine } from './playerAudioEngine';

export type RepeatMode = 'OFF' | 'ALL' | 'ONE';

export interface PlaybackContext {
  type: 'playlist';
  playlistId: number;
}

export interface PlayTrackOptions {
  playlist?: MusicFileDto[];
  playlistItemIds?: number[];
  context?: PlaybackContext | null;
  targetIndex?: number;
  preserveShuffle?: boolean;
  shuffle?: boolean;
  initialTimeSec?: number;
}

export interface AddToQueueResult {
  added: boolean;
}

export interface AddTracksToQueueResult {
  addedCount: number;
  duplicateCount: number;
}

interface PlayerState {
  currentTrack: MusicFileDto | null;
  streamUrl: string | null;
  queue: MusicFileDto[];
  shuffledQueue: MusicFileDto[];
  queueSlotIds: (number | null)[];
  shuffledSlotIds: (number | null)[];
  playbackContext: PlaybackContext | null;
  queueIndex: number;
  isPlaying: boolean;
  isLoading: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  isMuted: boolean;
  repeatMode: RepeatMode;
  isShuffle: boolean;

  // Actions
  playTrack: (
    track: MusicFileDto,
    playlistOrOptions?: MusicFileDto[] | PlayTrackOptions,
  ) => Promise<void>;
  togglePlay: () => void;
  pause: () => void;
  resume: () => void;
  seekTo: (timeInSeconds: number) => void;
  setVolume: (volume: number) => void;
  initVolumeFromUser: (volumePercent: number) => void;
  initPlaybackState: (state: PlaybackStateDto) => void;
  toggleMute: () => void;
  toggleRepeat: () => void;
  toggleShuffle: () => void;
  playNext: () => void;
  playPrev: () => void;
  addToQueue: (track: MusicFileDto) => AddToQueueResult;
  addTracksToQueue: (tracks: MusicFileDto[]) => AddTracksToQueueResult;
  removeFromQueue: (index: number) => void;
  clearQueue: () => void;
  reorderQueue: (fromIndex: number, toIndex: number) => void;
  updateTrackInfo: (track: MusicFileDto) => void;
  invalidateTrackAudio: (track: MusicFileDto) => void;
}

interface ShuffledCycle {
  queue: MusicFileDto[];
  slotIds: (number | null)[];
}

interface NextTrackCandidate {
  track: MusicFileDto;
  targetIndex: number;
  nextShuffleCycle: ShuffledCycle | null;
}

const INITIAL_VOLUME_KEY = 'musichub_volume';
const loadSavedVolume = (): number => {
  if (typeof window !== 'undefined') {
    const saved = localStorage.getItem(INITIAL_VOLUME_KEY);
    if (saved !== null) {
      const parsed = parseFloat(saved);
      if (!isNaN(parsed) && parsed >= 0 && parsed <= 1) {
        return parsed;
      }
    }
  }
  return 1;
};

function fisherYatesShuffle<T>(array: T[]): T[] {
  const result = [...array];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const temp = result[i];
    result[i] = result[j];
    result[j] = temp;
  }
  return result;
}

function shuffleQueueWithSlots(tracks: MusicFileDto[], slotIds: (number | null)[]): ShuffledCycle {
  const indices = fisherYatesShuffle(tracks.map((_, idx) => idx));
  return {
    queue: indices.map((idx) => tracks[idx]),
    slotIds: indices.map((idx) => slotIds[idx] ?? null),
  };
}

// In-memory stream URL cache to minimize transition delay & network latency
const STREAM_URL_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
interface CachedStreamUrl {
  playUrl: string;
  durationMs?: number | null;
  cachedAt: number;
}
const streamUrlCache = new Map<number, CachedStreamUrl>();

const getCachedOrFetchPlayUrl = async (trackId: number): Promise<PlayUrlResult> => {
  const cached = streamUrlCache.get(trackId);
  const now = Date.now();
  if (cached && now - cached.cachedAt < STREAM_URL_CACHE_TTL_MS) {
    return { playUrl: cached.playUrl, durationMs: cached.durationMs ?? null };
  }
  const result = await musicApi.getPlayUrl(trackId);
  streamUrlCache.set(trackId, {
    playUrl: result.playUrl,
    durationMs: result.durationMs,
    cachedAt: Date.now(),
  });
  return result;
};

// In-memory artwork URL cache to avoid redundant network calls and mid-song metadata reloads
const ARTWORK_URL_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour
interface CachedArtworkUrl {
  artworkUrl: string | null;
  cachedAt: number;
}
const artworkUrlCache = new Map<number, CachedArtworkUrl>();

const getCachedArtworkUrl = (trackId: number): string | null | undefined => {
  const cached = artworkUrlCache.get(trackId);
  if (cached && Date.now() - cached.cachedAt < ARTWORK_URL_CACHE_TTL_MS) {
    return cached.artworkUrl;
  }
  return undefined;
};

const cacheArtworkUrl = (trackId: number, url: string | null) => {
  artworkUrlCache.set(trackId, {
    artworkUrl: url,
    cachedAt: Date.now(),
  });
};

const prefetchTrackArtwork = (track: MusicFileDto) => {
  if (!track.artworkUrl && track.hasArtwork) {
    const cachedArt = getCachedArtworkUrl(track.id);
    if (cachedArt === undefined) {
      musicApi
        .getArtworkUrl(track.id)
        .then((url) => {
          cacheArtworkUrl(track.id, url);
        })
        .catch(() => {});
    }
  }
};

// Monotonically increasing counters to prevent race conditions during rapid skipping or preload
let playSequenceCounter = 0;
let pendingResumeSeek: { seq: number; timeSec: number } | null = null;
let pendingNextShuffleCycle: ShuffledCycle | null = null;

let preloadRequestSeq = 0;
let preloadInFlightTrackId: number | null = null;
let lastPreloadAttemptAt = 0;
const PRELOAD_RETRY_COOLDOWN_MS = 5000;

const PLAYBACK_SYNC_DEBOUNCE_MS = 2500;
const PLAYBACK_SYNC_INTERVAL_MS = 10_000;
const PAUSE_SYNC_DEDUP_MS = 200;

let volumeDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let playbackDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let lastPlaybackSyncAt = 0;
let lastPauseFlushAt = 0;
let hasPendingPlaybackSync = false;

// Media Session API helpers
const syncMediaSessionMetadata = (
  track: MusicFileDto | null,
  getCurrentTrackId?: () => number | undefined,
) => {
  if (typeof window === 'undefined' || !('mediaSession' in navigator)) {
    return;
  }

  if (!track) {
    navigator.mediaSession.metadata = null;
    navigator.mediaSession.playbackState = 'none';
    return;
  }

  const buildArtwork = (url?: string | null): MediaImage[] => {
    if (url) {
      return [
        { src: url, sizes: '96x96' },
        { src: url, sizes: '128x128' },
        { src: url, sizes: '192x192' },
        { src: url, sizes: '256x256' },
        { src: url, sizes: '384x384' },
        { src: url, sizes: '512x512' },
      ];
    }
    return [{ src: '/logo.png', sizes: '512x512', type: 'image/png' }];
  };

  const cachedArt = getCachedArtworkUrl(track.id);
  const resolvedArtworkUrl = track.artworkUrl || cachedArt;

  navigator.mediaSession.metadata = new MediaMetadata({
    title: track.title || track.fileName,
    artist: track.artist || '알 수 없는 아티스트',
    album: track.album || '',
    artwork: buildArtwork(resolvedArtworkUrl),
  });

  if (!resolvedArtworkUrl && track.hasArtwork) {
    musicApi
      .getArtworkUrl(track.id)
      .then((url) => {
        cacheArtworkUrl(track.id, url);
        if (url && (!getCurrentTrackId || getCurrentTrackId() === track.id)) {
          navigator.mediaSession.metadata = new MediaMetadata({
            title: track.title || track.fileName,
            artist: track.artist || '알 수 없는 아티스트',
            album: track.album || '',
            artwork: buildArtwork(url),
          });
        }
      })
      .catch(() => {
        // Fallback artwork is already in place
      });
  }
};

const syncMediaSessionPlaybackState = (isPlaying: boolean) => {
  if (typeof window === 'undefined' || !('mediaSession' in navigator)) {
    return;
  }
  navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
};

let lastMediaSessionSyncTime = 0;
let lastMediaSessionSyncPosition = 0;

const resetMediaSessionSync = () => {
  lastMediaSessionSyncTime = 0;
  lastMediaSessionSyncPosition = 0;
};

const initialVolume = loadSavedVolume();
let hasRecordedPlayForCurrentTrack = false;

const resolveDurationFromTrackAndAudio = (
  durationMs: number | null | undefined,
  audio: HTMLAudioElement,
): number => {
  if (durationMs && durationMs > 0) {
    return durationMs / 1000;
  }
  if (!isNaN(audio.duration) && isFinite(audio.duration) && audio.duration > 0) {
    return audio.duration;
  }
  return 0;
};

const recordTrackPlayedOnce = (track: MusicFileDto | null) => {
  if (hasRecordedPlayForCurrentTrack || !track) {
    return;
  }
  hasRecordedPlayForCurrentTrack = true;
  musicApi
    .recordPlayed(track.id)
    .then(() => {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('musichub:track-played', {
            detail: { trackId: track.id },
          }),
        );
      }
    })
    .catch(() => {});
};

// Forward declarations populated once store and engine are created
let advanceToNextTrackRef: (isAutoAdvance: boolean) => void = () => {};
let ensureNextTrackPreloadedRef: (options?: { forceRefreshIfExpired?: boolean }) => void = () => {};
let syncMediaSessionPositionRef: (force?: boolean) => void = () => {};
let flushPlaybackSyncNowRef: (options?: { keepalive?: boolean }) => void = () => {};

const audioEngine = createPlayerAudioEngine(initialVolume, {
  onTimeUpdate: (audio) => {
    if (pendingResumeSeek && pendingResumeSeek.seq === playSequenceCounter) {
      return;
    }
    usePlayerStore.setState({ currentTime: audio.currentTime });
    if (!audio.paused && audio.readyState >= 3) {
      syncMediaSessionPositionRef(false);

      const dur = audio.duration;
      const currentPos = audio.currentTime;

      // 1. Defer next track standby preload until current audio has stably buffered & played
      // for at least 3s (or 1.5s if short track), leaving initial bandwidth for current audio.
      const startThreshold = dur > 0 && dur < 10 ? 1.5 : 3;
      if (currentPos >= startThreshold) {
        ensureNextTrackPreloadedRef();
      }

      // 2. When nearing the end of current track (within 20s), ensure standby media is fresh
      if (dur > 0 && dur - currentPos <= 20) {
        ensureNextTrackPreloadedRef({ forceRefreshIfExpired: true });
      }

      // 3. Record recently played when track has been actively listened to for >= 15s (or 50% if short)
      if (!hasRecordedPlayForCurrentTrack) {
        const playThreshold = dur > 0 && dur < 30 ? dur * 0.5 : 15;
        if (currentPos >= playThreshold) {
          recordTrackPlayedOnce(usePlayerStore.getState().currentTrack);
        }
      }

      // 4. Periodic 10-second timeline snapshot during active playback
      if (
        userApi.isLoggedIn() &&
        usePlayerStore.getState().currentTrack &&
        Date.now() - lastPlaybackSyncAt >= PLAYBACK_SYNC_INTERVAL_MS
      ) {
        flushPlaybackSyncNowRef();
      }
    }
  },

  onDurationChange: (audio) => {
    if (!isNaN(audio.duration) && isFinite(audio.duration)) {
      usePlayerStore.setState({ duration: audio.duration });
      syncMediaSessionPositionRef(true);
    }
  },

  onLoadedMetadata: (audio) => {
    if (pendingResumeSeek && pendingResumeSeek.seq === playSequenceCounter) {
      const dur = audio.duration;
      const targetTime =
        !isNaN(dur) && isFinite(dur) && dur > 0
          ? Math.min(pendingResumeSeek.timeSec, dur)
          : pendingResumeSeek.timeSec;
      pendingResumeSeek = null;
      if (targetTime > 0) {
        audio.currentTime = targetTime;
        usePlayerStore.setState({ currentTime: targetTime });
      }
    }
    if (!isNaN(audio.duration)) {
      usePlayerStore.setState({ duration: audio.duration, isLoading: false });
      resetMediaSessionSync();
      syncMediaSessionPositionRef(true);
    }
  },

  onWaiting: () => {
    // Buffering stalled: freeze position state in OS with rate 0 so clock does not runaway
    syncMediaSessionPositionRef(true);
  },

  onPlaying: () => {
    // Audio frames actively rendering into hardware: anchor OS position state with accurate timestamp
    audioEngine.setTransitioning(false);
    usePlayerStore.setState({ isPlaying: true, isLoading: false });
    lastPlaybackSyncAt = Date.now();
    syncMediaSessionPlaybackState(true);
    resetMediaSessionSync();
    syncMediaSessionPositionRef(true);

    // If tab is already backgrounded (e.g., auto-advanced while on mobile home screen),
    // immediately preload the following track without waiting for throttled timeupdate events.
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      ensureNextTrackPreloadedRef({ forceRefreshIfExpired: true });
    }
  },

  onPlay: (audio) => {
    usePlayerStore.setState({ isPlaying: true });
    syncMediaSessionPlaybackState(true);
    if (audio.readyState >= 3) {
      syncMediaSessionPositionRef(true);
    }
  },

  onPause: (audio) => {
    // Suppress spurious 'paused' state during automatic track transitions so OS media controls
    // do not deactivate the background audio session between tracks.
    if (audioEngine.isTransitioning() || audio.ended) {
      return;
    }
    usePlayerStore.setState({ isPlaying: false });
    syncMediaSessionPlaybackState(false);
    syncMediaSessionPositionRef(true);
    if (
      usePlayerStore.getState().currentTrack &&
      Date.now() - lastPauseFlushAt > PAUSE_SYNC_DEDUP_MS
    ) {
      lastPauseFlushAt = Date.now();
      flushPlaybackSyncNowRef();
    }
  },

  onSeeked: () => {
    resetMediaSessionSync();
    syncMediaSessionPositionRef(true);
  },

  onEnded: (audio) => {
    const state = usePlayerStore.getState();
    recordTrackPlayedOnce(state.currentTrack);

    if (state.repeatMode === 'ONE') {
      audioEngine.setTransitioning(true);
      audio.currentTime = 0;
      audio
        .play()
        .then(() => {
          audioEngine.setTransitioning(false);
        })
        .catch(() => {
          audioEngine.setTransitioning(false);
          usePlayerStore.setState({ isPlaying: false });
          syncMediaSessionPlaybackState(false);
        });
    } else {
      advanceToNextTrackRef(true);
    }
  },

  onError: () => {
    pendingResumeSeek = null;
    audioEngine.setTransitioning(false);
    usePlayerStore.setState({ isPlaying: false, isLoading: false });
    syncMediaSessionPlaybackState(false);
  },
});

const syncMediaSessionPosition = (force = false) => {
  if (
    typeof window === 'undefined' ||
    !('mediaSession' in navigator) ||
    !('setPositionState' in navigator.mediaSession)
  ) {
    return;
  }

  const activeAudio = audioEngine.getActiveAudio();
  const dur = activeAudio.duration;
  if (!isNaN(dur) && dur > 0 && isFinite(dur)) {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const currentPos = Math.min(Math.max(0, activeAudio.currentTime), dur);

    // If audio is paused or buffering (not yet ready to render frames), rate must be 0 to freeze OS timeline
    const isPlaybackActive = !activeAudio.paused && activeAudio.readyState >= 3;
    const effectiveRate = isPlaybackActive ? activeAudio.playbackRate || 1 : 0;

    // If not forced, throttle updates to once every 4 seconds,
    // or when clock drift exceeds 1.2 seconds from the projected playback position
    if (!force && lastMediaSessionSyncTime > 0 && isPlaybackActive) {
      const elapsedSec = (now - lastMediaSessionSyncTime) / 1000;
      const expectedPos = lastMediaSessionSyncPosition + elapsedSec * effectiveRate;
      const drift = Math.abs(currentPos - expectedPos);

      if (elapsedSec < 4 && drift < 1.2) {
        return;
      }
    }

    try {
      navigator.mediaSession.setPositionState({
        duration: dur,
        playbackRate: effectiveRate,
        position: currentPos,
      });
      lastMediaSessionSyncTime = now;
      lastMediaSessionSyncPosition = currentPos;
    } catch {
      // Ignore potential state race conditions during rapid skipping or unbuffered seek
    }
  }
};
syncMediaSessionPositionRef = syncMediaSessionPosition;

const buildPlaybackPayload = () => {
  const state = usePlayerStore.getState();
  const activeAudio = audioEngine.getActiveAudio();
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

const flushPlaybackSyncNow = (options?: { keepalive?: boolean }) => {
  if (playbackDebounceTimer) {
    clearTimeout(playbackDebounceTimer);
    playbackDebounceTimer = null;
  }
  hasPendingPlaybackSync = false;
  lastPlaybackSyncAt = Date.now();

  if (!userApi.isLoggedIn()) {
    return;
  }

  const payload = buildPlaybackPayload();
  if (options?.keepalive) {
    playbackApi.flushPlaybackStateKeepalive(payload);
    return;
  }

  playbackApi.updatePlaybackState(payload).catch((err) => {
    console.error('Failed to sync playback state to server:', err);
  });
};
flushPlaybackSyncNowRef = flushPlaybackSyncNow;

const schedulePlaybackSync = () => {
  if (playbackDebounceTimer) {
    clearTimeout(playbackDebounceTimer);
  }
  hasPendingPlaybackSync = true;
  playbackDebounceTimer = setTimeout(() => {
    playbackDebounceTimer = null;
    flushPlaybackSyncNow();
  }, PLAYBACK_SYNC_DEBOUNCE_MS);
};

const resolveNextTrackCandidate = (): NextTrackCandidate | null => {
  const state = usePlayerStore.getState();
  const isShuffleActive = state.isShuffle && state.shuffledQueue.length > 0;
  const activeQueue = isShuffleActive ? state.shuffledQueue : state.queue;
  const activeSlots = isShuffleActive ? state.shuffledSlotIds : state.queueSlotIds;
  if (activeQueue.length === 0) {
    return null;
  }

  const nextIndex = state.queueIndex + 1;
  if (nextIndex < activeQueue.length) {
    const track = activeQueue[nextIndex];
    return track ? { track, targetIndex: nextIndex, nextShuffleCycle: null } : null;
  }

  if (state.repeatMode !== 'ALL') {
    return null;
  }

  if (isShuffleActive) {
    if (!pendingNextShuffleCycle || pendingNextShuffleCycle.queue.length !== activeQueue.length) {
      pendingNextShuffleCycle = shuffleQueueWithSlots(activeQueue, activeSlots);
    }
    const firstTrack = pendingNextShuffleCycle.queue[0];
    return firstTrack
      ? { track: firstTrack, targetIndex: 0, nextShuffleCycle: pendingNextShuffleCycle }
      : null;
  }

  const firstTrack = activeQueue[0];
  return firstTrack ? { track: firstTrack, targetIndex: 0, nextShuffleCycle: null } : null;
};

const ensureNextTrackPreloaded = (options?: { forceRefreshIfExpired?: boolean }) => {
  const state = usePlayerStore.getState();
  if (!state.currentTrack) {
    return;
  }

  if (state.repeatMode === 'ONE') {
    audioEngine.clearStandby();
    return;
  }

  const candidate = resolveNextTrackCandidate();
  if (!candidate) {
    audioEngine.clearStandby();
    return;
  }

  const nextTrack = candidate.track;
  prefetchTrackArtwork(nextTrack);

  const standby = audioEngine.getStandbyState();
  const now = Date.now();
  const isStandbyFresh =
    standby.trackId === nextTrack.id &&
    standby.status !== 'error' &&
    now - standby.loadedAt < STREAM_URL_CACHE_TTL_MS;

  if (isStandbyFresh) {
    return;
  }

  if (preloadInFlightTrackId === nextTrack.id) {
    return;
  }

  if (!options?.forceRefreshIfExpired && now - lastPreloadAttemptAt < PRELOAD_RETRY_COOLDOWN_MS) {
    return;
  }

  lastPreloadAttemptAt = now;
  preloadInFlightTrackId = nextTrack.id;
  const reqSeq = ++preloadRequestSeq;

  getCachedOrFetchPlayUrl(nextTrack.id)
    .then((result) => {
      if (preloadInFlightTrackId === nextTrack.id) {
        preloadInFlightTrackId = null;
      }
      if (reqSeq !== preloadRequestSeq) {
        return;
      }
      const latestState = usePlayerStore.getState();
      if (!latestState.currentTrack || latestState.repeatMode === 'ONE') {
        return;
      }
      const latestCandidate = resolveNextTrackCandidate();
      if (!latestCandidate || latestCandidate.track.id !== nextTrack.id) {
        return;
      }
      audioEngine.preloadStandby(nextTrack.id, result.playUrl, result.durationMs);
    })
    .catch(() => {
      if (preloadInFlightTrackId === nextTrack.id) {
        preloadInFlightTrackId = null;
      }
    });
};
ensureNextTrackPreloadedRef = ensureNextTrackPreloaded;

const syncStandbyToNextTrack = () => {
  preloadRequestSeq++;
  preloadInFlightTrackId = null;
  const state = usePlayerStore.getState();
  const candidate = resolveNextTrackCandidate();
  const standby = audioEngine.getStandbyState();

  if (state.repeatMode === 'ONE' || !candidate) {
    audioEngine.clearStandby();
    return;
  }

  if (standby.trackId !== null && standby.trackId !== candidate.track.id) {
    audioEngine.clearStandby();
  }

  if (state.isPlaying) {
    ensureNextTrackPreloaded({ forceRefreshIfExpired: true });
  }
};

export const usePlayerStore = create<PlayerState>((set, get) => {
  // Register standard Media Session API action handlers
  if (typeof window !== 'undefined' && 'mediaSession' in navigator) {
    const actions: [MediaSessionAction, MediaSessionActionHandler][] = [
      ['play', () => get().resume()],
      ['pause', () => get().pause()],
      ['previoustrack', () => get().playPrev()],
      ['nexttrack', () => get().playNext()],
      [
        'seekto',
        (details) => {
          if (details.seekTime !== undefined && !isNaN(details.seekTime)) {
            get().seekTo(details.seekTime);
          }
        },
      ],
      [
        'seekbackward',
        (details) => {
          const skip = details.seekOffset || 10;
          get().seekTo(Math.max(0, audioEngine.getActiveAudio().currentTime - skip));
        },
      ],
      [
        'seekforward',
        (details) => {
          const skip = details.seekOffset || 10;
          const activeAudio = audioEngine.getActiveAudio();
          const dur = activeAudio.duration;
          const target = activeAudio.currentTime + skip;
          get().seekTo(dur > 0 && !isNaN(dur) ? Math.min(dur, target) : target);
        },
      ],
      ['stop', () => get().pause()],
    ];

    for (const [action, handler] of actions) {
      try {
        navigator.mediaSession.setActionHandler(action, handler);
      } catch {
        // Ignore unsupported optional actions in specific browsers
      }
    }
  }

  const executePlayTrack = async (
    track: MusicFileDto,
    playlistOrOptions?: MusicFileDto[] | PlayTrackOptions,
    isAutoAdvance = false,
  ) => {
    const currentSeq = ++playSequenceCounter;
    preloadRequestSeq++;
    preloadInFlightTrackId = null;

    if (!isAutoAdvance) {
      // Unlock standby element synchronously inside the user-gesture call stack
      // so background auto-advance works in iOS Safari/WebKit.
      audioEngine.unlockStandbyAudio();
    }

    const state = get();
    let playlist: MusicFileDto[] | undefined;
    let playlistItemIds: number[] | undefined;
    let context: PlaybackContext | null | undefined;
    let targetIndex: number | undefined;
    let preserveShuffle = false;
    let shuffleOption: boolean | undefined;
    let initialTimeSec = 0;

    if (Array.isArray(playlistOrOptions)) {
      playlist = playlistOrOptions;
    } else if (playlistOrOptions) {
      playlist = playlistOrOptions.playlist;
      playlistItemIds = playlistOrOptions.playlistItemIds;
      context = playlistOrOptions.context;
      targetIndex = playlistOrOptions.targetIndex;
      preserveShuffle = playlistOrOptions.preserveShuffle ?? false;
      shuffleOption = playlistOrOptions.shuffle;
      if (
        typeof playlistOrOptions.initialTimeSec === 'number' &&
        playlistOrOptions.initialTimeSec > 0
      ) {
        initialTimeSec = playlistOrOptions.initialTimeSec;
      }
    }

    let updatedQueue = state.queue;
    let updatedShuffledQueue = state.shuffledQueue;
    let updatedQueueSlotIds = state.queueSlotIds;
    let updatedShuffledSlotIds = state.shuffledSlotIds;
    let updatedContext = state.playbackContext;
    const nextIsShuffle = shuffleOption !== undefined ? shuffleOption : state.isShuffle;
    let newIndex = targetIndex ?? -1;

    const isNewPlaylist = Boolean(playlist && playlist.length > 0);
    if (isNewPlaylist || !preserveShuffle) {
      pendingNextShuffleCycle = null;
    }

    if (isNewPlaylist && playlist) {
      updatedQueue = [...playlist];
      updatedQueueSlotIds =
        playlistItemIds && playlistItemIds.length === playlist.length
          ? [...playlistItemIds]
          : playlist.map(() => null);
      updatedContext = context ?? null;

      if (newIndex === -1) {
        const idx = updatedQueue.findIndex((t) => t.id === track.id);
        newIndex = idx !== -1 ? idx : 0;
      } else {
        newIndex = Math.min(Math.max(0, newIndex), updatedQueue.length - 1);
      }

      if (nextIsShuffle) {
        const otherIndices = updatedQueue.map((_, idx) => idx).filter((idx) => idx !== newIndex);
        const shuffledIndices = [newIndex, ...fisherYatesShuffle(otherIndices)];
        updatedShuffledQueue = shuffledIndices.map((idx) => updatedQueue[idx]);
        updatedShuffledSlotIds = shuffledIndices.map((idx) => updatedQueueSlotIds[idx] ?? null);
        newIndex = 0;
      } else {
        updatedShuffledQueue = [];
        updatedShuffledSlotIds = [];
      }
    } else {
      // Play from existing queue (playNext, playPrev, or selecting a track inside queue)
      if (nextIsShuffle) {
        if (!preserveShuffle) {
          let targetIdx = updatedQueue.findIndex((t) => t.id === track.id);
          if (targetIdx === -1) {
            updatedQueue = [...updatedQueue, track];
            updatedQueueSlotIds = [...updatedQueueSlotIds, null];
            targetIdx = updatedQueue.length - 1;
          }
          const otherIndices = updatedQueue.map((_, idx) => idx).filter((idx) => idx !== targetIdx);
          const shuffledIndices = [targetIdx, ...fisherYatesShuffle(otherIndices)];
          updatedShuffledQueue = shuffledIndices.map((idx) => updatedQueue[idx]);
          updatedShuffledSlotIds = shuffledIndices.map((idx) => updatedQueueSlotIds[idx] ?? null);
          newIndex = 0;
        } else {
          if (newIndex === -1) {
            const foundIdx = updatedShuffledQueue.findIndex((t) => t.id === track.id);
            newIndex = foundIdx !== -1 ? foundIdx : 0;
          }
        }
      } else {
        if (newIndex === -1) {
          const foundIdx = updatedQueue.findIndex((t) => t.id === track.id);
          if (foundIdx !== -1) {
            newIndex = foundIdx;
          } else {
            updatedQueue = [...updatedQueue, track];
            updatedQueueSlotIds = [...updatedQueueSlotIds, null];
            newIndex = updatedQueue.length - 1;
          }
        }
      }
    }

    hasRecordedPlayForCurrentTrack = false;
    pendingResumeSeek = initialTimeSec > 0 ? { seq: currentSeq, timeSec: initialTimeSec } : null;

    set({
      currentTrack: track,
      queue: updatedQueue,
      shuffledQueue: updatedShuffledQueue,
      queueSlotIds: updatedQueueSlotIds,
      shuffledSlotIds: updatedShuffledSlotIds,
      playbackContext: updatedContext,
      queueIndex: newIndex,
      isShuffle: nextIsShuffle,
      isLoading: true,
      currentTime: initialTimeSec,
    });

    syncMediaSessionMetadata(track, () => get().currentTrack?.id);
    schedulePlaybackSync();

    const triggerImmediateBgPreload = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        ensureNextTrackPreloaded({ forceRefreshIfExpired: true });
      }
    };

    // 1. Preloaded standby swap path: zero network delay, synchronous play() on ended handover
    const standby = audioEngine.getStandbyState();
    const now = Date.now();
    const isStandbyValid =
      standby.trackId === track.id &&
      Boolean(standby.playUrl) &&
      standby.status !== 'error' &&
      (standby.readyState >= 4 || now - standby.loadedAt < STREAM_URL_CACHE_TTL_MS);

    if (isStandbyValid && standby.playUrl) {
      audioEngine.setTransitioning(true);
      const { activeAudio, previousAudio } = audioEngine.swapToStandby();
      if (!isAutoAdvance) {
        previousAudio.pause();
      }
      if (initialTimeSec > 0) {
        activeAudio.currentTime = initialTimeSec;
      }
      resetMediaSessionSync();

      try {
        const playPromise = activeAudio.play();
        audioEngine.resetInactiveAudio(previousAudio);
        await playPromise;

        if (currentSeq !== playSequenceCounter) {
          return;
        }

        audioEngine.setTransitioning(false);
        audioEngine.markActiveUnlocked();
        set({
          streamUrl: standby.playUrl,
          duration: resolveDurationFromTrackAndAudio(standby.durationMs, activeAudio),
          isPlaying: true,
          isLoading: false,
        });
        triggerImmediateBgPreload();
        return;
      } catch (err: unknown) {
        if (currentSeq !== playSequenceCounter) {
          return;
        }
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        console.warn('Standby audio handover failed, falling back to fresh fetch:', err);
        streamUrlCache.delete(track.id);
      }
    } else if (standby.trackId !== null && standby.trackId !== track.id) {
      audioEngine.clearStandby();
    }

    // 2. Fast URL-cache path (standby did not preload this track, e.g., arbitrary jump)
    const cached = streamUrlCache.get(track.id);
    const isCached = Boolean(cached && Date.now() - cached.cachedAt < STREAM_URL_CACHE_TTL_MS);

    if (isCached && cached) {
      if (!isAutoAdvance) {
        audioEngine.pauseActive();
      } else {
        audioEngine.setTransitioning(true);
      }

      const activeAudio = audioEngine.getActiveAudio();
      activeAudio.preload = 'auto';
      activeAudio.src = cached.playUrl;
      if (initialTimeSec > 0) {
        activeAudio.currentTime = initialTimeSec;
      }
      resetMediaSessionSync();

      try {
        await activeAudio.play();

        if (currentSeq !== playSequenceCounter) {
          return;
        }

        audioEngine.setTransitioning(false);
        audioEngine.markActiveUnlocked();
        set({
          streamUrl: cached.playUrl,
          duration: resolveDurationFromTrackAndAudio(cached.durationMs, activeAudio),
          isPlaying: true,
          isLoading: false,
        });
        triggerImmediateBgPreload();
        return;
      } catch (err: unknown) {
        if (currentSeq !== playSequenceCounter) {
          return;
        }
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        console.warn('Cached audio playback failed, falling back to fresh fetch:', err);
        streamUrlCache.delete(track.id);
      }
    }

    // 3. Slow path: URL is not cached or fast-path playback failed.
    // Pause immediately on manual skips to stop lingering audio; on auto-advance,
    // keep transitioning flag active without calling pause() so OS audio session stays alive.
    if (!isAutoAdvance) {
      audioEngine.stopActive();
    } else {
      audioEngine.setTransitioning(true);
    }
    resetMediaSessionSync();

    try {
      const { playUrl, durationMs } = await getCachedOrFetchPlayUrl(track.id);

      if (currentSeq !== playSequenceCounter) {
        return;
      }

      const activeAudio = audioEngine.getActiveAudio();
      activeAudio.preload = 'auto';
      activeAudio.src = playUrl;
      if (initialTimeSec > 0) {
        activeAudio.currentTime = initialTimeSec;
      }
      await activeAudio.play();

      if (currentSeq !== playSequenceCounter) {
        return;
      }

      audioEngine.setTransitioning(false);
      audioEngine.markActiveUnlocked();
      set({
        streamUrl: playUrl,
        duration: resolveDurationFromTrackAndAudio(durationMs, activeAudio),
        isPlaying: true,
        isLoading: false,
      });
      triggerImmediateBgPreload();
    } catch (err: unknown) {
      if (currentSeq !== playSequenceCounter) {
        return;
      }

      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }

      console.error('Audio playback error:', err);
      audioEngine.setTransitioning(false);
      set({ isPlaying: false, isLoading: false });
      syncMediaSessionPlaybackState(false);
    }
  };

  const advanceToNextTrack = (isAutoAdvance: boolean) => {
    const candidate = resolveNextTrackCandidate();
    if (!candidate) {
      audioEngine.setTransitioning(false);
      set({ isPlaying: false });
      syncMediaSessionPlaybackState(false);
      schedulePlaybackSync();
      return;
    }

    if (candidate.nextShuffleCycle) {
      set({
        shuffledQueue: candidate.nextShuffleCycle.queue,
        shuffledSlotIds: candidate.nextShuffleCycle.slotIds,
        queueIndex: 0,
      });
      pendingNextShuffleCycle = null;
    }

    void executePlayTrack(
      candidate.track,
      { targetIndex: candidate.targetIndex, preserveShuffle: true },
      isAutoAdvance,
    );
  };
  advanceToNextTrackRef = advanceToNextTrack;

  return {
    currentTrack: null,
    streamUrl: null,
    queue: [],
    shuffledQueue: [],
    queueSlotIds: [],
    shuffledSlotIds: [],
    playbackContext: null,
    queueIndex: -1,
    isPlaying: false,
    isLoading: false,
    currentTime: 0,
    duration: 0,
    volume: initialVolume,
    isMuted: initialVolume === 0,
    repeatMode: 'OFF',
    isShuffle: false,

    playTrack: (track, playlistOrOptions) => executePlayTrack(track, playlistOrOptions, false),

    togglePlay: () => {
      const { isPlaying, currentTrack, streamUrl, queueIndex, currentTime } = get();
      if (!currentTrack) {
        return;
      }

      if (isPlaying) {
        get().pause();
        return;
      }

      audioEngine.unlockStandbyAudio();
      const activeAudio = audioEngine.getActiveAudio();

      if (!streamUrl || !activeAudio.src) {
        void executePlayTrack(
          currentTrack,
          {
            targetIndex: Math.max(0, queueIndex),
            preserveShuffle: true,
            initialTimeSec: currentTime > 0 ? currentTime : undefined,
          },
          false,
        );
      } else {
        activeAudio
          .play()
          .then(() => {
            audioEngine.markActiveUnlocked();
          })
          .catch(() => {
            set({ isPlaying: false });
          });
      }
    },

    pause: () => {
      audioEngine.setTransitioning(false);
      audioEngine.pauseActive();
      lastPauseFlushAt = Date.now();
      flushPlaybackSyncNow();
    },

    resume: () => {
      const { currentTrack, streamUrl, queueIndex, currentTime } = get();
      if (!currentTrack) {
        return;
      }

      audioEngine.unlockStandbyAudio();
      const activeAudio = audioEngine.getActiveAudio();

      if (!streamUrl || !activeAudio.src) {
        void executePlayTrack(
          currentTrack,
          {
            targetIndex: Math.max(0, queueIndex),
            preserveShuffle: true,
            initialTimeSec: currentTime > 0 ? currentTime : undefined,
          },
          false,
        );
        return;
      }

      activeAudio
        .play()
        .then(() => {
          audioEngine.markActiveUnlocked();
        })
        .catch(() => {
          set({ isPlaying: false });
        });
    },

    seekTo: (timeInSeconds: number) => {
      if (isNaN(timeInSeconds)) {
        return;
      }
      const activeAudio = audioEngine.getActiveAudio();
      if (get().streamUrl && activeAudio.src) {
        activeAudio.currentTime = timeInSeconds;
      }
      set({ currentTime: timeInSeconds });
      syncMediaSessionPosition(true);
      schedulePlaybackSync();
    },

    setVolume: (volume: number) => {
      const safeVol = Math.max(0, Math.min(1, volume));
      audioEngine.setVolume(safeVol);
      audioEngine.setMuted(safeVol === 0);
      set({ volume: safeVol, isMuted: safeVol === 0 });

      if (typeof window !== 'undefined') {
        localStorage.setItem(INITIAL_VOLUME_KEY, safeVol.toString());
      }

      // 5-second debounce to sync volume to server
      if (volumeDebounceTimer) {
        clearTimeout(volumeDebounceTimer);
      }
      volumeDebounceTimer = setTimeout(() => {
        if (userApi.isLoggedIn()) {
          const volumePercent = Math.round(safeVol * 100);
          userApi.updateVolume(volumePercent).catch((err) => {
            console.error('Failed to sync volume to server:', err);
          });
        }
      }, 5000);
    },

    initVolumeFromUser: (volumePercent: number) => {
      const safeVol = Math.max(0, Math.min(100, volumePercent)) / 100;
      audioEngine.setVolume(safeVol);
      audioEngine.setMuted(safeVol === 0);
      set({ volume: safeVol, isMuted: safeVol === 0 });

      if (typeof window !== 'undefined') {
        localStorage.setItem(INITIAL_VOLUME_KEY, safeVol.toString());
      }
    },

    initPlaybackState: (state: PlaybackStateDto) => {
      if (!state.currentTrack && state.queue.length === 0) {
        return;
      }

      pendingNextShuffleCycle = null;
      audioEngine.stopAndResetAll();
      lastPlaybackSyncAt = Date.now();
      const posSeconds = state.currentPositionMs / 1000;
      const durationSec = state.currentTrack?.durationMs ? state.currentTrack.durationMs / 1000 : 0;

      // Restore metadata and timeline only; defer stream URL fetch & audio buffering until playback starts.
      set({
        currentTrack: state.currentTrack,
        streamUrl: null,
        queue: [...state.queue],
        shuffledQueue: [...state.shuffledQueue],
        queueSlotIds: state.queue.map(() => null),
        shuffledSlotIds: state.shuffledQueue.map(() => null),
        playbackContext: null,
        queueIndex: state.queueIndex,
        isShuffle: state.isShuffle,
        repeatMode: state.repeatMode,
        currentTime: posSeconds,
        duration: durationSec,
        isPlaying: false,
        isLoading: false,
      });

      if (state.currentTrack) {
        resetMediaSessionSync();
        syncMediaSessionMetadata(state.currentTrack, () => get().currentTrack?.id);
      }
    },

    toggleMute: () => {
      const { isMuted, volume } = get();
      const nextMuted = !isMuted;
      audioEngine.setMuted(nextMuted);
      set({ isMuted: nextMuted });
      if (!nextMuted && volume === 0) {
        audioEngine.setVolume(0.5);
        set({ volume: 0.5 });
      }
    },

    toggleRepeat: () => {
      const current = get().repeatMode;
      const next: RepeatMode = current === 'OFF' ? 'ALL' : current === 'ALL' ? 'ONE' : 'OFF';
      pendingNextShuffleCycle = null;
      set({ repeatMode: next });
      schedulePlaybackSync();
      syncStandbyToNextTrack();
    },

    toggleShuffle: () => {
      const { isShuffle, queue, queueSlotIds, shuffledSlotIds, queueIndex, currentTrack } = get();
      const nextShuffle = !isShuffle;
      pendingNextShuffleCycle = null;

      if (nextShuffle) {
        if (queue.length > 0 && currentTrack) {
          const validCurrentIdx =
            queueIndex >= 0 &&
            queueIndex < queue.length &&
            queue[queueIndex]?.id === currentTrack.id
              ? queueIndex
              : queue.findIndex((t) => t.id === currentTrack.id);
          if (validCurrentIdx !== -1) {
            const otherIndices = queue
              .map((_, idx) => idx)
              .filter((idx) => idx !== validCurrentIdx);
            const shuffledIndices = [validCurrentIdx, ...fisherYatesShuffle(otherIndices)];
            set({
              isShuffle: true,
              shuffledQueue: shuffledIndices.map((idx) => queue[idx]),
              shuffledSlotIds: shuffledIndices.map((idx) => queueSlotIds[idx] ?? null),
              queueIndex: 0,
            });
          } else {
            const shuffledIndices = fisherYatesShuffle(queue.map((_, idx) => idx));
            set({
              isShuffle: true,
              shuffledQueue: [currentTrack, ...shuffledIndices.map((idx) => queue[idx])],
              shuffledSlotIds: [null, ...shuffledIndices.map((idx) => queueSlotIds[idx] ?? null)],
              queueIndex: 0,
            });
          }
        } else {
          const shuffledIndices = fisherYatesShuffle(queue.map((_, idx) => idx));
          set({
            isShuffle: true,
            shuffledQueue: shuffledIndices.map((idx) => queue[idx]),
            shuffledSlotIds: shuffledIndices.map((idx) => queueSlotIds[idx] ?? null),
            queueIndex: 0,
          });
        }
      } else {
        let originalIdx = 0;
        const activeSlotId = shuffledSlotIds[queueIndex];
        if (activeSlotId != null) {
          const slotIdx = queueSlotIds.indexOf(activeSlotId);
          if (slotIdx !== -1) {
            originalIdx = slotIdx;
          }
        } else if (currentTrack) {
          const found = queue.findIndex((t) => t.id === currentTrack.id);
          if (found !== -1) {
            originalIdx = found;
          }
        }
        set({
          isShuffle: false,
          shuffledQueue: [],
          shuffledSlotIds: [],
          queueIndex: originalIdx,
        });
      }
      schedulePlaybackSync();
      syncStandbyToNextTrack();
    },

    playNext: () => {
      advanceToNextTrack(false);
    },

    playPrev: () => {
      const { queue, shuffledQueue, queueIndex, isShuffle, currentTime } = get();
      const activeQueue = isShuffle && shuffledQueue.length > 0 ? shuffledQueue : queue;
      if (activeQueue.length === 0) {
        return;
      }

      // If playing for more than 3 seconds, restart current track
      if (currentTime > 3) {
        audioEngine.getActiveAudio().currentTime = 0;
        return;
      }

      let prevIndex = queueIndex - 1;
      if (prevIndex < 0) {
        prevIndex = activeQueue.length - 1;
      }

      const prevTrack = activeQueue[prevIndex];
      if (prevTrack) {
        void executePlayTrack(prevTrack, { targetIndex: prevIndex, preserveShuffle: true }, false);
      }
    },

    addToQueue: (track: MusicFileDto): AddToQueueResult => {
      pendingNextShuffleCycle = null;
      set((prev) => {
        const nextQueue = [...prev.queue, track];
        const nextQueueSlotIds = [...prev.queueSlotIds, null];
        const nextShuffled = prev.isShuffle ? [...prev.shuffledQueue, track] : prev.shuffledQueue;
        const nextShuffledSlotIds = prev.isShuffle
          ? [...prev.shuffledSlotIds, null]
          : prev.shuffledSlotIds;
        return {
          queue: nextQueue,
          shuffledQueue: nextShuffled,
          queueSlotIds: nextQueueSlotIds,
          shuffledSlotIds: nextShuffledSlotIds,
        };
      });
      schedulePlaybackSync();
      syncStandbyToNextTrack();
      return { added: true };
    },

    addTracksToQueue: (newTracks: MusicFileDto[]): AddTracksToQueueResult => {
      if (newTracks.length === 0) {
        return { addedCount: 0, duplicateCount: 0 };
      }
      pendingNextShuffleCycle = null;
      set((prev) => {
        const nullSlots = newTracks.map(() => null);
        const nextQueue = [...prev.queue, ...newTracks];
        const nextQueueSlotIds = [...prev.queueSlotIds, ...nullSlots];
        const nextShuffled = prev.isShuffle
          ? [...prev.shuffledQueue, ...newTracks]
          : prev.shuffledQueue;
        const nextShuffledSlotIds = prev.isShuffle
          ? [...prev.shuffledSlotIds, ...nullSlots]
          : prev.shuffledSlotIds;
        return {
          queue: nextQueue,
          shuffledQueue: nextShuffled,
          queueSlotIds: nextQueueSlotIds,
          shuffledSlotIds: nextShuffledSlotIds,
        };
      });
      schedulePlaybackSync();
      syncStandbyToNextTrack();
      return { addedCount: newTracks.length, duplicateCount: 0 };
    },

    removeFromQueue: (index: number) => {
      pendingNextShuffleCycle = null;
      set((prev) => {
        const isShuffleActive = prev.isShuffle && prev.shuffledQueue.length > 0;
        const activeQueue = isShuffleActive ? prev.shuffledQueue : prev.queue;
        const trackToRemove = activeQueue[index];
        if (!trackToRemove) {
          return prev;
        }

        const isCurrentPlaying = index === prev.queueIndex;

        let nextQueue: MusicFileDto[];
        let nextShuffled: MusicFileDto[];
        let nextQueueSlotIds: (number | null)[];
        let nextShuffledSlotIds: (number | null)[];

        if (isShuffleActive) {
          const removedSlotId = prev.shuffledSlotIds[index] ?? null;
          nextShuffled = prev.shuffledQueue.filter((_, i) => i !== index);
          nextShuffledSlotIds = prev.shuffledSlotIds.filter((_, i) => i !== index);

          const removeQueueIdx =
            removedSlotId != null
              ? prev.queueSlotIds.indexOf(removedSlotId)
              : prev.queue.findIndex((t) => t.id === trackToRemove.id);
          nextQueue =
            removeQueueIdx !== -1 ? prev.queue.filter((_, i) => i !== removeQueueIdx) : prev.queue;
          nextQueueSlotIds =
            removeQueueIdx !== -1
              ? prev.queueSlotIds.filter((_, i) => i !== removeQueueIdx)
              : prev.queueSlotIds;
        } else {
          nextQueue = prev.queue.filter((_, i) => i !== index);
          nextQueueSlotIds = prev.queueSlotIds.filter((_, i) => i !== index);
          nextShuffled = prev.shuffledQueue;
          nextShuffledSlotIds = prev.shuffledSlotIds;
        }

        const currentList = isShuffleActive ? nextShuffled : nextQueue;
        let nextIdx = prev.queueIndex;
        if (index < prev.queueIndex) {
          nextIdx -= 1;
        } else if (index === prev.queueIndex && nextIdx >= currentList.length) {
          nextIdx = Math.max(0, currentList.length - 1);
        }

        if (isCurrentPlaying) {
          playSequenceCounter++;
          audioEngine.setTransitioning(false);
          audioEngine.stopActive();
          audioEngine.clearStandby();
          syncMediaSessionMetadata(null);
          return {
            currentTrack: null,
            streamUrl: null,
            queue: nextQueue,
            shuffledQueue: nextShuffled,
            queueSlotIds: nextQueueSlotIds,
            shuffledSlotIds: nextShuffledSlotIds,
            queueIndex: -1,
            isPlaying: false,
            isLoading: false,
            currentTime: 0,
            duration: 0,
          };
        }

        return {
          queue: nextQueue,
          shuffledQueue: nextShuffled,
          queueSlotIds: nextQueueSlotIds,
          shuffledSlotIds: nextShuffledSlotIds,
          queueIndex: nextIdx,
        };
      });
      schedulePlaybackSync();
      syncStandbyToNextTrack();
    },

    clearQueue: () => {
      playSequenceCounter++;
      preloadRequestSeq++;
      preloadInFlightTrackId = null;
      pendingNextShuffleCycle = null;
      audioEngine.setTransitioning(false);
      audioEngine.stopAndResetAll();
      set({
        currentTrack: null,
        streamUrl: null,
        queue: [],
        shuffledQueue: [],
        queueSlotIds: [],
        shuffledSlotIds: [],
        playbackContext: null,
        queueIndex: -1,
        isPlaying: false,
        isLoading: false,
        currentTime: 0,
        duration: 0,
      });
      syncMediaSessionMetadata(null);
      schedulePlaybackSync();
    },

    reorderQueue: (fromIndex: number, toIndex: number) => {
      pendingNextShuffleCycle = null;
      set((prev) => {
        const isShuffleActive = prev.isShuffle && prev.shuffledQueue.length > 0;
        const activeList = isShuffleActive ? [...prev.shuffledQueue] : [...prev.queue];
        const activeSlots = isShuffleActive ? [...prev.shuffledSlotIds] : [...prev.queueSlotIds];
        if (
          fromIndex < 0 ||
          fromIndex >= activeList.length ||
          toIndex < 0 ||
          toIndex >= activeList.length ||
          fromIndex === toIndex
        ) {
          return prev;
        }

        const [movedItem] = activeList.splice(fromIndex, 1);
        activeList.splice(toIndex, 0, movedItem);

        const [movedSlot] = activeSlots.splice(fromIndex, 1);
        activeSlots.splice(toIndex, 0, movedSlot ?? null);

        // Keep queueIndex synchronized with the moved slot (safe for duplicate track IDs)
        let nextQueueIndex = prev.queueIndex;
        if (prev.queueIndex === fromIndex) {
          nextQueueIndex = toIndex;
        } else if (fromIndex < prev.queueIndex && toIndex >= prev.queueIndex) {
          nextQueueIndex = prev.queueIndex - 1;
        } else if (fromIndex > prev.queueIndex && toIndex <= prev.queueIndex) {
          nextQueueIndex = prev.queueIndex + 1;
        }

        if (isShuffleActive) {
          return {
            shuffledQueue: activeList,
            shuffledSlotIds: activeSlots,
            queueIndex: nextQueueIndex,
          };
        } else {
          return {
            queue: activeList,
            queueSlotIds: activeSlots,
            queueIndex: nextQueueIndex,
          };
        }
      });
      schedulePlaybackSync();
      syncStandbyToNextTrack();
    },

    updateTrackInfo: (track: MusicFileDto) => {
      const { currentTrack, queue, shuffledQueue } = get();
      const updatedQueue = queue.map((t) => (t.id === track.id ? { ...t, ...track } : t));
      const updatedShuffled = shuffledQueue.map((t) =>
        t.id === track.id ? { ...t, ...track } : t,
      );
      if (pendingNextShuffleCycle) {
        pendingNextShuffleCycle = {
          ...pendingNextShuffleCycle,
          queue: pendingNextShuffleCycle.queue.map((t) =>
            t.id === track.id ? { ...t, ...track } : t,
          ),
        };
      }
      const updatedCurrent =
        currentTrack?.id === track.id ? { ...currentTrack, ...track } : currentTrack;
      if (currentTrack?.id === track.id) {
        syncMediaSessionMetadata(updatedCurrent, () => get().currentTrack?.id);
      }
      set({
        queue: updatedQueue,
        shuffledQueue: updatedShuffled,
        currentTrack: updatedCurrent,
      });
    },

    invalidateTrackAudio: (track: MusicFileDto) => {
      streamUrlCache.delete(track.id);
      const { currentTrack, queue, shuffledQueue } = get();
      const updatedQueue = queue.map((t) => (t.id === track.id ? { ...t, ...track } : t));
      const updatedShuffled = shuffledQueue.map((t) =>
        t.id === track.id ? { ...t, ...track } : t,
      );
      if (pendingNextShuffleCycle) {
        pendingNextShuffleCycle = {
          ...pendingNextShuffleCycle,
          queue: pendingNextShuffleCycle.queue.map((t) =>
            t.id === track.id ? { ...t, ...track } : t,
          ),
        };
      }
      const isCurrentTarget = currentTrack?.id === track.id;
      const updatedCurrent = isCurrentTarget ? { ...currentTrack, ...track } : currentTrack;

      if (audioEngine.getStandbyState().trackId === track.id) {
        audioEngine.clearStandby();
      }

      if (isCurrentTarget) {
        playSequenceCounter++;
        audioEngine.setTransitioning(false);
        audioEngine.stopAndResetActive();
        syncMediaSessionMetadata(updatedCurrent, () => get().currentTrack?.id);
        syncMediaSessionPlaybackState(false);
        set({
          queue: updatedQueue,
          shuffledQueue: updatedShuffled,
          currentTrack: updatedCurrent,
          streamUrl: null,
          isPlaying: false,
          isLoading: false,
          currentTime: 0,
          duration: track.durationMs ? track.durationMs / 1000 : 0,
        });
      } else {
        set({
          queue: updatedQueue,
          shuffledQueue: updatedShuffled,
        });
        syncStandbyToNextTrack();
      }
    },
  };
});

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  const flushOnBackgroundOrExit = () => {
    const state = usePlayerStore.getState();
    if (!userApi.isLoggedIn() || !state.currentTrack) {
      return;
    }
    if (state.isPlaying || hasPendingPlaybackSync) {
      flushPlaybackSyncNow({ keepalive: true });
    }
  };

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      const state = usePlayerStore.getState();
      if (state.isPlaying && state.currentTrack) {
        ensureNextTrackPreloaded({ forceRefreshIfExpired: true });
      }
      flushOnBackgroundOrExit();
    }
  });

  window.addEventListener('pagehide', flushOnBackgroundOrExit);
}
