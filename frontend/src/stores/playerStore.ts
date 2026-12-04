import { create } from 'zustand';
import type { MusicFileDto, PlayUrlResult } from '../types/music';
import type { PlaybackStateDto } from '../types/playback';
import { musicApi } from '../api/musicApi';
import { userApi } from '../api/userApi';
import { playbackApi } from '../api/playbackApi';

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
    cachedAt: now,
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

// Prefetch next track stream URL & artwork ahead of time to allow zero-delay handover
// and prevent mobile OS tab freezing during lockscreen / background playback
const prefetchTrack = (track: MusicFileDto) => {
  const trackId = track.id;
  const now = Date.now();

  // 1. Prefetch stream URL
  const cachedStream = streamUrlCache.get(trackId);
  if (!cachedStream || now - cachedStream.cachedAt >= STREAM_URL_CACHE_TTL_MS) {
    musicApi
      .getPlayUrl(trackId)
      .then((result) => {
        streamUrlCache.set(trackId, {
          playUrl: result.playUrl,
          durationMs: result.durationMs,
          cachedAt: Date.now(),
        });
      })
      .catch(() => {
        // Ignore prefetch failures; fallback fetch will run when actually played
      });
  }

  // 2. Prefetch artwork URL if track has artwork and no direct URL yet
  if (!track.artworkUrl && track.hasArtwork) {
    const cachedArt = getCachedArtworkUrl(trackId);
    if (cachedArt === undefined) {
      musicApi
        .getArtworkUrl(trackId)
        .then((url) => {
          cacheArtworkUrl(trackId, url);
        })
        .catch(() => {});
    }
  }
};

const prefetchNextTrackFromState = (state: {
  queue: MusicFileDto[];
  shuffledQueue: MusicFileDto[];
  queueIndex: number;
  isShuffle: boolean;
  repeatMode: RepeatMode;
}) => {
  const activeQueue =
    state.isShuffle && state.shuffledQueue.length > 0 ? state.shuffledQueue : state.queue;
  if (activeQueue.length === 0) return;

  let nextIndex = state.queueIndex + 1;
  if (nextIndex >= activeQueue.length) {
    if (state.repeatMode === 'ALL') {
      nextIndex = 0;
    } else {
      return;
    }
  }

  const nextTrack = activeQueue[nextIndex];
  if (nextTrack) {
    prefetchTrack(nextTrack);
  }
};

// Monotonically increasing counter to prevent race conditions during rapid track skipping
let playSequenceCounter = 0;
let pendingResumeSeek: { seq: number; timeSec: number } | null = null;

const PLAYBACK_SYNC_DEBOUNCE_MS = 2500;
const PLAYBACK_SYNC_INTERVAL_MS = 10_000;
const PAUSE_SYNC_DEDUP_MS = 200;

let volumeDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let playbackDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let lastPlaybackSyncAt = 0;
let lastPauseFlushAt = 0;
let hasPendingPlaybackSync = false;

const buildPlaybackPayload = () => {
  const state = usePlayerStore.getState();
  const activeTimeSec = audioElement.readyState >= 1 ? audioElement.currentTime : state.currentTime;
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

const syncMediaSessionPosition = (force = false) => {
  if (
    typeof window === 'undefined' ||
    !('mediaSession' in navigator) ||
    !('setPositionState' in navigator.mediaSession)
  ) {
    return;
  }

  const dur = audioElement.duration;
  if (!isNaN(dur) && dur > 0 && isFinite(dur)) {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const currentPos = Math.min(Math.max(0, audioElement.currentTime), dur);

    // If audio is paused or buffering (not yet ready to render frames), rate must be 0 to freeze OS timeline
    const isPlaybackActive = !audioElement.paused && audioElement.readyState >= 3;
    const effectiveRate = isPlaybackActive ? audioElement.playbackRate || 1 : 0;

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

// Native HTML5 Audio singleton
const initialVolume = loadSavedVolume();
const audioElement = new Audio();
// Start with 'none' so restored sessions do not eagerly download audio until the user hits play;
// switched to 'auto' when active playback begins to prevent background/lockscreen underruns.
audioElement.preload = 'none';
audioElement.volume = initialVolume;
audioElement.muted = initialVolume === 0;

// Set audioSession playback mode on iOS Safari (16.4+) to prevent lockscreen audio cut-offs
if (typeof window !== 'undefined' && 'audioSession' in navigator) {
  try {
    (navigator as unknown as { audioSession: { type: string } }).audioSession.type = 'playback';
  } catch {
    // Ignore unsupported browser environments
  }
}

let hasPrefetchedForCurrentTrack = false;
let hasRecordedPlayForCurrentTrack = false;

export const usePlayerStore = create<PlayerState>((set, get) => {
  const prefetchNextTrack = () => prefetchNextTrackFromState(get());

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
          get().seekTo(Math.max(0, audioElement.currentTime - skip));
        },
      ],
      [
        'seekforward',
        (details) => {
          const skip = details.seekOffset || 10;
          const dur = audioElement.duration;
          const target = audioElement.currentTime + skip;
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

  // Setup audio event listeners
  audioElement.addEventListener('timeupdate', () => {
    if (pendingResumeSeek && pendingResumeSeek.seq === playSequenceCounter) {
      return;
    }
    set({ currentTime: audioElement.currentTime });
    if (!audioElement.paused && audioElement.readyState >= 3) {
      syncMediaSessionPosition(false);

      const dur = audioElement.duration;
      const currentPos = audioElement.currentTime;

      // 1. Defer next track prefetch until current audio has stably buffered & played for at least 6s
      // (or if short track, when >= 2s), leaving 100% bandwidth for initial audio buffering
      if (!hasPrefetchedForCurrentTrack) {
        const threshold = dur > 0 && dur < 10 ? 2 : 6;
        if (currentPos >= threshold) {
          hasPrefetchedForCurrentTrack = true;
          prefetchNextTrack();
        }
      }

      // 2. When nearing the end of current track (within 15 seconds), guarantee next track is fresh in cache
      if (dur > 0 && dur - currentPos <= 15) {
        prefetchNextTrack();
      }

      // 3. Record recently played when track has been actively listened to for at least 15s (or 50% if short track)
      if (!hasRecordedPlayForCurrentTrack) {
        const playThreshold = dur > 0 && dur < 30 ? dur * 0.5 : 15;
        if (currentPos >= playThreshold) {
          hasRecordedPlayForCurrentTrack = true;
          const { currentTrack } = get();
          if (currentTrack) {
            musicApi
              .recordPlayed(currentTrack.id)
              .then(() => {
                if (typeof window !== 'undefined') {
                  window.dispatchEvent(
                    new CustomEvent('musichub:track-played', {
                      detail: { trackId: currentTrack.id },
                    }),
                  );
                }
              })
              .catch(() => {});
          }
        }
      }

      // 4. Periodic 10-second timeline snapshot during active playback
      if (
        userApi.isLoggedIn() &&
        get().currentTrack &&
        Date.now() - lastPlaybackSyncAt >= PLAYBACK_SYNC_INTERVAL_MS
      ) {
        flushPlaybackSyncNow();
      }
    }
  });

  audioElement.addEventListener('durationchange', () => {
    if (!isNaN(audioElement.duration) && isFinite(audioElement.duration)) {
      set({ duration: audioElement.duration });
      syncMediaSessionPosition(true);
    }
  });

  audioElement.addEventListener('loadedmetadata', () => {
    if (pendingResumeSeek && pendingResumeSeek.seq === playSequenceCounter) {
      const dur = audioElement.duration;
      const targetTime =
        !isNaN(dur) && isFinite(dur) && dur > 0
          ? Math.min(pendingResumeSeek.timeSec, dur)
          : pendingResumeSeek.timeSec;
      pendingResumeSeek = null;
      if (targetTime > 0) {
        audioElement.currentTime = targetTime;
        set({ currentTime: targetTime });
      }
    }
    if (!isNaN(audioElement.duration)) {
      set({ duration: audioElement.duration, isLoading: false });
      resetMediaSessionSync();
      syncMediaSessionPosition(true);
    }
  });

  audioElement.addEventListener('waiting', () => {
    // Buffering stalled: freeze position state in OS with rate 0 so clock does not runaway
    syncMediaSessionPosition(true);
  });

  audioElement.addEventListener('playing', () => {
    // Audio frames actively rendering into hardware: anchor OS position state with accurate timestamp
    set({ isPlaying: true, isLoading: false });
    lastPlaybackSyncAt = Date.now();
    syncMediaSessionPlaybackState(true);
    resetMediaSessionSync();
    syncMediaSessionPosition(true);
  });

  audioElement.addEventListener('play', () => {
    set({ isPlaying: true });
    syncMediaSessionPlaybackState(true);
    // If audio is already buffered (e.g. unpausing), anchor immediately;
    // otherwise 'playing' event will anchor once the audio buffer arrives
    if (audioElement.readyState >= 3) {
      syncMediaSessionPosition(true);
    }
  });

  audioElement.addEventListener('pause', () => {
    set({ isPlaying: false });
    syncMediaSessionPlaybackState(false);
    syncMediaSessionPosition(true);
    if (
      !audioElement.ended &&
      get().currentTrack &&
      Date.now() - lastPauseFlushAt > PAUSE_SYNC_DEDUP_MS
    ) {
      lastPauseFlushAt = Date.now();
      flushPlaybackSyncNow();
    }
  });

  audioElement.addEventListener('seeked', () => {
    resetMediaSessionSync();
    syncMediaSessionPosition(true);
  });

  audioElement.addEventListener('ended', () => {
    if (!hasRecordedPlayForCurrentTrack) {
      hasRecordedPlayForCurrentTrack = true;
      const { currentTrack } = get();
      if (currentTrack) {
        musicApi
          .recordPlayed(currentTrack.id)
          .then(() => {
            if (typeof window !== 'undefined') {
              window.dispatchEvent(
                new CustomEvent('musichub:track-played', {
                  detail: { trackId: currentTrack.id },
                }),
              );
            }
          })
          .catch(() => {});
      }
    }
    const { repeatMode, playNext } = get();
    if (repeatMode === 'ONE') {
      audioElement.currentTime = 0;
      audioElement.play().catch(() => {
        set({ isPlaying: false });
        syncMediaSessionPlaybackState(false);
      });
    } else {
      playNext();
    }
  });

  audioElement.addEventListener('error', () => {
    pendingResumeSeek = null;
    set({ isPlaying: false, isLoading: false });
    syncMediaSessionPlaybackState(false);
  });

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

    playTrack: async (
      track: MusicFileDto,
      playlistOrOptions?: MusicFileDto[] | PlayTrackOptions,
    ) => {
      const currentSeq = ++playSequenceCounter;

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
        // 기존 대기열에서 재생 (playNext, playPrev, 또는 대기열 내 트랙 선택)
        if (nextIsShuffle) {
          if (!preserveShuffle) {
            // 셔플 모드에서 큐에 없는 외부 곡을 재생하거나 새 컨텍스트일 때만 재셔플
            let targetIdx = updatedQueue.findIndex((t) => t.id === track.id);
            if (targetIdx === -1) {
              updatedQueue = [...updatedQueue, track];
              updatedQueueSlotIds = [...updatedQueueSlotIds, null];
              targetIdx = updatedQueue.length - 1;
            }
            const otherIndices = updatedQueue
              .map((_, idx) => idx)
              .filter((idx) => idx !== targetIdx);
            const shuffledIndices = [targetIdx, ...fisherYatesShuffle(otherIndices)];
            updatedShuffledQueue = shuffledIndices.map((idx) => updatedQueue[idx]);
            updatedShuffledSlotIds = shuffledIndices.map((idx) => updatedQueueSlotIds[idx] ?? null);
            newIndex = 0;
          } else {
            // preserveShuffle === true (playNext / playPrev 등 기존 셔플 순서 유지)
            if (newIndex === -1) {
              const foundIdx = updatedShuffledQueue.findIndex((t) => t.id === track.id);
              newIndex = foundIdx !== -1 ? foundIdx : 0;
            }
          }
        } else {
          // 순차 모드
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

      hasPrefetchedForCurrentTrack = false;
      hasRecordedPlayForCurrentTrack = false;
      audioElement.preload = 'auto';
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

      // 1. Fast path: check if stream URL is already cached (e.g. via prefetch)
      const now = Date.now();
      const cached = streamUrlCache.get(track.id);
      const isCached = Boolean(cached && now - cached.cachedAt < STREAM_URL_CACHE_TTL_MS);

      if (isCached && cached) {
        // Immediately assign src and play synchronously without pausing first,
        // avoiding audio session tear-down and background tab suspension on mobile OS.
        audioElement.src = cached.playUrl;
        if (initialTimeSec > 0) {
          audioElement.currentTime = initialTimeSec;
        }
        resetMediaSessionSync();

        try {
          await audioElement.play();

          if (currentSeq !== playSequenceCounter) {
            return;
          }

          set({
            streamUrl: cached.playUrl,
            duration: cached.durationMs ? cached.durationMs / 1000 : 0,
            isPlaying: true,
            isLoading: false,
          });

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

      // 2. Slow path: URL is not cached or cached play failed.
      // Pause existing audio while fetching to prevent lingering sound during network wait.
      audioElement.pause();
      audioElement.currentTime = 0;
      resetMediaSessionSync();

      try {
        const { playUrl, durationMs } = await getCachedOrFetchPlayUrl(track.id);

        // 사용자가 그 사이에 다른 곡을 요청했으면 이 응답은 무시
        if (currentSeq !== playSequenceCounter) {
          return;
        }

        audioElement.src = playUrl;
        if (initialTimeSec > 0) {
          audioElement.currentTime = initialTimeSec;
        }
        await audioElement.play();

        if (currentSeq !== playSequenceCounter) {
          return;
        }

        set({
          streamUrl: playUrl,
          duration: durationMs ? durationMs / 1000 : 0,
          isPlaying: true,
          isLoading: false,
        });
      } catch (err: unknown) {
        if (currentSeq !== playSequenceCounter) {
          return;
        }

        // AbortError: 다음 곡 선택으로 인해 이전 play()가 중단된 정상 동작이므로 멈춤 상태로 전환하지 않음
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }

        console.error('Audio playback error:', err);
        set({ isPlaying: false, isLoading: false });
      }
    },

    togglePlay: () => {
      const { isPlaying, currentTrack, streamUrl, queueIndex, currentTime } = get();
      if (!currentTrack) {
        return;
      }

      if (isPlaying) {
        get().pause();
      } else if (!streamUrl || !audioElement.src) {
        void get().playTrack(currentTrack, {
          targetIndex: Math.max(0, queueIndex),
          preserveShuffle: true,
          initialTimeSec: currentTime > 0 ? currentTime : undefined,
        });
      } else {
        audioElement.play().catch(() => {
          set({ isPlaying: false });
        });
      }
    },

    pause: () => {
      audioElement.pause();
      lastPauseFlushAt = Date.now();
      flushPlaybackSyncNow();
    },

    resume: () => {
      const { currentTrack, streamUrl, queueIndex, currentTime } = get();
      if (currentTrack) {
        if (!streamUrl || !audioElement.src) {
          void get().playTrack(currentTrack, {
            targetIndex: Math.max(0, queueIndex),
            preserveShuffle: true,
            initialTimeSec: currentTime > 0 ? currentTime : undefined,
          });
          return;
        }
        audioElement.play().catch(() => {
          set({ isPlaying: false });
        });
      }
    },

    seekTo: (timeInSeconds: number) => {
      if (isNaN(timeInSeconds)) {
        return;
      }
      if (get().streamUrl && audioElement.src) {
        audioElement.currentTime = timeInSeconds;
      }
      set({ currentTime: timeInSeconds });
      syncMediaSessionPosition(true);
      schedulePlaybackSync();
    },

    setVolume: (volume: number) => {
      const safeVol = Math.max(0, Math.min(1, volume));
      audioElement.volume = safeVol;
      audioElement.muted = safeVol === 0;
      set({ volume: safeVol, isMuted: safeVol === 0 });

      if (typeof window !== 'undefined') {
        localStorage.setItem(INITIAL_VOLUME_KEY, safeVol.toString());
      }

      // 5초(5000ms) 디바운스로 서버에 동기화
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
      audioElement.volume = safeVol;
      audioElement.muted = safeVol === 0;
      set({ volume: safeVol, isMuted: safeVol === 0 });

      if (typeof window !== 'undefined') {
        localStorage.setItem(INITIAL_VOLUME_KEY, safeVol.toString());
      }
    },

    initPlaybackState: (state: PlaybackStateDto) => {
      if (!state.currentTrack && state.queue.length === 0) {
        return;
      }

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
      audioElement.muted = nextMuted;
      set({ isMuted: nextMuted });
      if (!nextMuted && volume === 0) {
        audioElement.volume = 0.5;
        set({ volume: 0.5 });
      }
    },

    toggleRepeat: () => {
      const current = get().repeatMode;
      const next: RepeatMode = current === 'OFF' ? 'ALL' : current === 'ALL' ? 'ONE' : 'OFF';
      set({ repeatMode: next });
      schedulePlaybackSync();
      prefetchNextTrack();
    },

    toggleShuffle: () => {
      const { isShuffle, queue, queueSlotIds, shuffledSlotIds, queueIndex, currentTrack } = get();
      const nextShuffle = !isShuffle;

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
      prefetchNextTrack();
    },

    playNext: () => {
      const { queue, shuffledQueue, queueIndex, isShuffle, repeatMode, playTrack } = get();
      const activeQueue = isShuffle && shuffledQueue.length > 0 ? shuffledQueue : queue;
      if (activeQueue.length === 0) {
        return;
      }

      let nextIndex = queueIndex + 1;
      if (nextIndex >= activeQueue.length) {
        if (repeatMode === 'ALL') {
          if (isShuffle) {
            const reShuffled = fisherYatesShuffle(activeQueue);
            set({ shuffledQueue: reShuffled, queueIndex: 0 });
            const nextTrack = reShuffled[0];
            if (nextTrack) {
              playTrack(nextTrack, { targetIndex: 0, preserveShuffle: true });
            }
            return;
          }
          nextIndex = 0;
        } else {
          set({ isPlaying: false });
          schedulePlaybackSync();
          return;
        }
      }

      const nextTrack = activeQueue[nextIndex];
      if (nextTrack) {
        playTrack(nextTrack, { targetIndex: nextIndex, preserveShuffle: true });
      }
    },

    playPrev: () => {
      const { queue, shuffledQueue, queueIndex, isShuffle, playTrack, currentTime } = get();
      const activeQueue = isShuffle && shuffledQueue.length > 0 ? shuffledQueue : queue;
      if (activeQueue.length === 0) {
        return;
      }

      // If playing for more than 3 seconds, restart current track
      if (currentTime > 3) {
        audioElement.currentTime = 0;
        return;
      }

      let prevIndex = queueIndex - 1;
      if (prevIndex < 0) {
        prevIndex = activeQueue.length - 1;
      }

      const prevTrack = activeQueue[prevIndex];
      if (prevTrack) {
        playTrack(prevTrack, { targetIndex: prevIndex, preserveShuffle: true });
      }
    },

    addToQueue: (track: MusicFileDto): AddToQueueResult => {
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
      prefetchNextTrack();
      return { added: true };
    },

    addTracksToQueue: (newTracks: MusicFileDto[]): AddTracksToQueueResult => {
      if (newTracks.length === 0) return { addedCount: 0, duplicateCount: 0 };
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
      prefetchNextTrack();
      return { addedCount: newTracks.length, duplicateCount: 0 };
    },

    removeFromQueue: (index: number) => {
      set((prev) => {
        const isShuffleActive = prev.isShuffle && prev.shuffledQueue.length > 0;
        const activeQueue = isShuffleActive ? prev.shuffledQueue : prev.queue;
        const trackToRemove = activeQueue[index];
        if (!trackToRemove) return prev;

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
          audioElement.pause();
          audioElement.currentTime = 0;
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
      prefetchNextTrack();
    },

    clearQueue: () => {
      playSequenceCounter++;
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
      audioElement.pause();
      audioElement.currentTime = 0;
      syncMediaSessionMetadata(null);
      schedulePlaybackSync();
    },

    reorderQueue: (fromIndex: number, toIndex: number) => {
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
      prefetchNextTrack();
    },

    updateTrackInfo: (track: MusicFileDto) => {
      const { currentTrack, queue, shuffledQueue } = get();
      const updatedQueue = queue.map((t) => (t.id === track.id ? { ...t, ...track } : t));
      const updatedShuffled = shuffledQueue.map((t) =>
        t.id === track.id ? { ...t, ...track } : t,
      );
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
      const isCurrentTarget = currentTrack?.id === track.id;
      const updatedCurrent = isCurrentTarget ? { ...currentTrack, ...track } : currentTrack;

      if (isCurrentTarget) {
        playSequenceCounter++;
        audioElement.pause();
        audioElement.removeAttribute('src');
        audioElement.load();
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
      flushOnBackgroundOrExit();
    }
  });

  window.addEventListener('pagehide', flushOnBackgroundOrExit);
}
