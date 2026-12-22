import { create } from 'zustand';
import type { MusicFileDto } from '../types/music';
import type { PlaybackStateDto } from '../types/playback';
import { musicApi } from '../api/musicApi';
import { createPlayerAudioEngine } from './player/audioEngine';
import {
  STREAM_URL_CACHE_TTL_MS,
  getCachedOrFetchPlayUrlEntry,
  getCachedStreamEntry,
  invalidateCachedStreamUrl,
  isStreamUrlExpired,
  prefetchTrackArtwork,
} from './player/mediaCache';
import {
  registerMediaSessionActionHandlers,
  resetMediaSessionSync,
  syncMediaSessionMetadata,
  syncMediaSessionPlaybackState,
  syncMediaSessionPosition,
} from './player/mediaSession';
import {
  createPlaybackSyncManager,
  loadSavedVolume,
  saveVolumeLocally,
  syncVolumeToServerDebounced,
} from './player/playbackSync';
import {
  computeRemovedFromQueueState,
  computeReorderedQueueState,
  computeReplacedQueueKeepingCurrent,
  computeToggledShuffleState,
  mapTrackAcrossQueues,
  resolveNextTrackCandidate,
  resolveQueueForPlayTrack,
} from './player/queueDomain';
import type {
  AddToQueueResult,
  AddTracksToQueueResult,
  NextTrackCandidate,
  PlaybackContext,
  PlayTrackOptions,
  PlayerState,
  RepeatMode,
  ShuffledCycle,
} from './player/types';

export type {
  RepeatMode,
  PlaybackContext,
  PlayTrackOptions,
  AddToQueueResult,
  AddTracksToQueueResult,
  PlayerState,
};

let playSequenceCounter = 0;
let pendingResumeSeek: { seq: number; timeSec: number } | null = null;
let pendingNextShuffleCycle: ShuffledCycle | null = null;
let activeStreamExpiresAtMs: number | null = null;

let preloadRequestSeq = 0;
let preloadInFlightTrackId: number | null = null;
let lastPreloadAttemptAt = 0;
const PRELOAD_RETRY_COOLDOWN_MS = 5000;

const applyInitialSeekOrDefer = (
  audio: HTMLAudioElement,
  initialTimeSec: number,
  seq: number,
): void => {
  if (initialTimeSec <= 0) {
    pendingResumeSeek = null;
    return;
  }
  if (audio.readyState >= 1) {
    pendingResumeSeek = null;
    const dur = audio.duration;
    const targetTime =
      !isNaN(dur) && isFinite(dur) && dur > 0 ? Math.min(initialTimeSec, dur) : initialTimeSec;
    if (targetTime > 0) {
      audio.currentTime = targetTime;
    }
    return;
  }
  pendingResumeSeek = { seq, timeSec: initialTimeSec };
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

let advanceToNextTrackRef: (isAutoAdvance: boolean) => void = () => {};
let ensureNextTrackPreloadedRef: (options?: { forceRefreshIfExpired?: boolean }) => void = () => {};
let onSyncAnchorRef: () => void = () => {};
let onPeriodicSyncRef: () => void = () => {};
let onPauseSyncRef: () => void = () => {};

const audioEngine = createPlayerAudioEngine(initialVolume, {
  onTimeUpdate: (audio) => {
    if (pendingResumeSeek && pendingResumeSeek.seq === playSequenceCounter) {
      return;
    }
    usePlayerStore.setState({ currentTime: audio.currentTime });
    if (!audio.paused && audio.readyState >= 3) {
      syncMediaSessionPosition(audio, false);

      const dur = audio.duration;
      const currentPos = audio.currentTime;

      const startThreshold = dur > 0 && dur < 10 ? 1.5 : 3;
      if (currentPos >= startThreshold) {
        ensureNextTrackPreloadedRef();
      }

      if (dur > 0 && dur - currentPos <= 20) {
        ensureNextTrackPreloadedRef({ forceRefreshIfExpired: true });
      }

      if (!hasRecordedPlayForCurrentTrack) {
        const playThreshold = dur > 0 && dur < 30 ? dur * 0.5 : 15;
        if (currentPos >= playThreshold) {
          recordTrackPlayedOnce(usePlayerStore.getState().currentTrack);
        }
      }

      onPeriodicSyncRef();
    }
  },

  onDurationChange: (audio) => {
    if (!isNaN(audio.duration) && isFinite(audio.duration)) {
      usePlayerStore.setState({ duration: audio.duration });
      syncMediaSessionPosition(audio, true);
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
      syncMediaSessionPosition(audio, true);
    }
  },

  onWaiting: (audio) => {
    syncMediaSessionPosition(audio, true);
  },

  onPlaying: (audio) => {
    audioEngine.setTransitioning(false);
    usePlayerStore.setState({ isPlaying: true, isLoading: false });
    onSyncAnchorRef();
    syncMediaSessionPlaybackState(true);
    resetMediaSessionSync();
    syncMediaSessionPosition(audio, true);

    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      ensureNextTrackPreloadedRef({ forceRefreshIfExpired: true });
    }
  },

  onPlay: (audio) => {
    usePlayerStore.setState({ isPlaying: true });
    syncMediaSessionPlaybackState(true);
    if (audio.readyState >= 3) {
      syncMediaSessionPosition(audio, true);
    }
  },

  onPause: (audio) => {
    if (audioEngine.isTransitioning() || audio.ended) {
      return;
    }
    usePlayerStore.setState({ isPlaying: false });
    syncMediaSessionPlaybackState(false);
    syncMediaSessionPosition(audio, true);
    onPauseSyncRef();
  },

  onSeeked: (audio) => {
    resetMediaSessionSync();
    syncMediaSessionPosition(audio, true);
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
    activeStreamExpiresAtMs = null;
    audioEngine.setTransitioning(false);
    usePlayerStore.setState({ isPlaying: false, isLoading: false });
    syncMediaSessionPlaybackState(false);
  },
});

const playbackSync = createPlaybackSyncManager({
  getSnapshot: () => usePlayerStore.getState(),
  getActiveAudio: audioEngine.getActiveAudio,
});
onSyncAnchorRef = playbackSync.markSyncAnchor;
onPeriodicSyncRef = playbackSync.maybeFlushPeriodic;
onPauseSyncRef = playbackSync.flushOnPauseIfDue;

const getNextTrackCandidate = (): NextTrackCandidate | null => {
  const state = usePlayerStore.getState();
  const { candidate, generatedNextCycle } = resolveNextTrackCandidate({
    queue: state.queue,
    shuffledQueue: state.shuffledQueue,
    queueSlotIds: state.queueSlotIds,
    shuffledSlotIds: state.shuffledSlotIds,
    queueIndex: state.queueIndex,
    isShuffle: state.isShuffle,
    repeatMode: state.repeatMode,
    pendingNextShuffleCycle,
  });
  if (generatedNextCycle) {
    pendingNextShuffleCycle = generatedNextCycle;
  }
  return candidate;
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

  const candidate = getNextTrackCandidate();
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
    (standby.expiresAtMs != null
      ? now < standby.expiresAtMs
      : now - standby.loadedAt < STREAM_URL_CACHE_TTL_MS);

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

  getCachedOrFetchPlayUrlEntry(nextTrack.id)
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
      const latestCandidate = getNextTrackCandidate();
      if (!latestCandidate || latestCandidate.track.id !== nextTrack.id) {
        return;
      }
      audioEngine.preloadStandby(
        nextTrack.id,
        result.playUrl,
        result.durationMs,
        result.expiresAtMs,
      );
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
  const candidate = getNextTrackCandidate();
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
  registerMediaSessionActionHandlers({
    resume: () => get().resume(),
    pause: () => get().pause(),
    playPrev: () => get().playPrev(),
    playNext: () => get().playNext(),
    seekTo: (sec) => get().seekTo(sec),
    getActiveAudio: audioEngine.getActiveAudio,
  });

  const finalizePlaybackSuccess = (
    playUrl: string,
    durationMs: number | null | undefined,
    expiresAtMs: number | null,
    activeAudio: HTMLAudioElement,
  ) => {
    activeStreamExpiresAtMs = expiresAtMs;
    audioEngine.setTransitioning(false);
    audioEngine.markActiveUnlocked();
    set({
      streamUrl: playUrl,
      duration: resolveDurationFromTrackAndAudio(durationMs, activeAudio),
      isPlaying: true,
      isLoading: false,
    });
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      ensureNextTrackPreloaded({ forceRefreshIfExpired: true });
    }
  };

  const executePlayTrack = async (
    track: MusicFileDto,
    playlistOrOptions?: MusicFileDto[] | PlayTrackOptions,
    isAutoAdvance = false,
  ) => {
    const currentSeq = ++playSequenceCounter;
    preloadRequestSeq++;
    preloadInFlightTrackId = null;

    if (!isAutoAdvance) {
      audioEngine.unlockStandbyAudio();
    }

    const resolution = resolveQueueForPlayTrack(get(), track, playlistOrOptions);
    if (resolution.shouldResetNextShuffleCycle) {
      pendingNextShuffleCycle = null;
    }

    hasRecordedPlayForCurrentTrack = false;
    pendingResumeSeek =
      resolution.initialTimeSec > 0
        ? { seq: currentSeq, timeSec: resolution.initialTimeSec }
        : null;

    set({
      currentTrack: track,
      queue: resolution.updatedQueue,
      shuffledQueue: resolution.updatedShuffledQueue,
      queueSlotIds: resolution.updatedQueueSlotIds,
      shuffledSlotIds: resolution.updatedShuffledSlotIds,
      playbackContext: resolution.updatedContext,
      queueIndex: resolution.newIndex,
      isShuffle: resolution.nextIsShuffle,
      isLoading: true,
      currentTime: resolution.initialTimeSec,
    });

    syncMediaSessionMetadata(track, () => get().currentTrack?.id);
    playbackSync.scheduleSync();

    // 1. Preloaded standby swap path
    const standby = audioEngine.getStandbyState();
    const now = Date.now();
    const isStandbyUrlValid =
      standby.expiresAtMs != null
        ? now < standby.expiresAtMs
        : now - standby.loadedAt < STREAM_URL_CACHE_TTL_MS;
    const isStandbyValid =
      standby.trackId === track.id &&
      Boolean(standby.playUrl) &&
      standby.status !== 'error' &&
      isStandbyUrlValid;

    if (isStandbyValid && standby.playUrl) {
      const standbyExpiresAtMs = standby.expiresAtMs;
      audioEngine.setTransitioning(true);
      const { activeAudio, previousAudio } = audioEngine.swapToStandby();
      if (!isAutoAdvance) {
        previousAudio.pause();
      }
      applyInitialSeekOrDefer(activeAudio, resolution.initialTimeSec, currentSeq);
      resetMediaSessionSync();

      try {
        const playPromise = activeAudio.play();
        audioEngine.resetInactiveAudio(previousAudio);
        await playPromise;

        if (currentSeq !== playSequenceCounter) {
          return;
        }
        finalizePlaybackSuccess(
          standby.playUrl,
          standby.durationMs,
          standbyExpiresAtMs,
          activeAudio,
        );
        return;
      } catch (err: unknown) {
        if (currentSeq !== playSequenceCounter) {
          return;
        }
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        console.warn('Standby audio handover failed, falling back to fresh fetch:', err);
        invalidateCachedStreamUrl(track.id);
      }
    } else if (standby.trackId !== null && standby.trackId !== track.id) {
      audioEngine.clearStandby();
    }

    // 2. Fast URL-cache path
    const cached = getCachedStreamEntry(track.id);
    if (cached) {
      if (!isAutoAdvance) {
        audioEngine.pauseActive();
      } else {
        audioEngine.setTransitioning(true);
      }

      const activeAudio = audioEngine.getActiveAudio();
      activeAudio.preload = 'auto';
      activeAudio.src = cached.playUrl;
      applyInitialSeekOrDefer(activeAudio, resolution.initialTimeSec, currentSeq);
      resetMediaSessionSync();

      try {
        await activeAudio.play();

        if (currentSeq !== playSequenceCounter) {
          return;
        }
        finalizePlaybackSuccess(cached.playUrl, cached.durationMs, cached.expiresAtMs, activeAudio);
        return;
      } catch (err: unknown) {
        if (currentSeq !== playSequenceCounter) {
          return;
        }
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        console.warn('Cached audio playback failed, falling back to fresh fetch:', err);
        invalidateCachedStreamUrl(track.id);
      }
    }

    // 3. Slow path: fetch fresh stream URL
    if (!isAutoAdvance) {
      audioEngine.stopActive();
    } else {
      audioEngine.setTransitioning(true);
    }
    activeStreamExpiresAtMs = null;
    resetMediaSessionSync();

    try {
      const { playUrl, durationMs, expiresAtMs } = await getCachedOrFetchPlayUrlEntry(track.id);

      if (currentSeq !== playSequenceCounter) {
        return;
      }

      const activeAudio = audioEngine.getActiveAudio();
      activeAudio.preload = 'auto';
      activeAudio.src = playUrl;
      applyInitialSeekOrDefer(activeAudio, resolution.initialTimeSec, currentSeq);
      await activeAudio.play();

      if (currentSeq !== playSequenceCounter) {
        return;
      }
      finalizePlaybackSuccess(playUrl, durationMs, expiresAtMs, activeAudio);
    } catch (err: unknown) {
      if (currentSeq !== playSequenceCounter) {
        return;
      }
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }

      console.error('Audio playback error:', err);
      activeStreamExpiresAtMs = null;
      audioEngine.setTransitioning(false);
      set({ isPlaying: false, isLoading: false });
      syncMediaSessionPlaybackState(false);
    }
  };

  const advanceToNextTrack = (isAutoAdvance: boolean) => {
    const candidate = getNextTrackCandidate();
    if (!candidate) {
      audioEngine.setTransitioning(false);
      set({ isPlaying: false });
      syncMediaSessionPlaybackState(false);
      playbackSync.scheduleSync();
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

  const resumeOrPlayCurrent = () => {
    const { currentTrack, streamUrl, queueIndex, currentTime } = get();
    if (!currentTrack) {
      return;
    }

    audioEngine.unlockStandbyAudio();
    const activeAudio = audioEngine.getActiveAudio();

    const isExpired = isStreamUrlExpired(activeStreamExpiresAtMs);
    if (!streamUrl || !activeAudio.src || isExpired) {
      if (isExpired) {
        invalidateCachedStreamUrl(currentTrack.id);
      }
      activeStreamExpiresAtMs = null;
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

    if (activeAudio.readyState < 3) {
      set({ isLoading: true });
    }

    activeAudio
      .play()
      .then(() => {
        audioEngine.markActiveUnlocked();
        set({ isLoading: false });
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') {
          set({ isLoading: false });
          return;
        }
        console.warn('Resume playback failed, refreshing stream URL:', err);
        invalidateCachedStreamUrl(currentTrack.id);
        activeStreamExpiresAtMs = null;
        void executePlayTrack(
          currentTrack,
          {
            targetIndex: Math.max(0, queueIndex),
            preserveShuffle: true,
            initialTimeSec: currentTime > 0 ? currentTime : undefined,
          },
          false,
        );
      });
  };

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

    unlockAudio: () => {
      audioEngine.unlockStandbyAudio();
    },

    replaceQueueKeepingCurrent: (tracks: MusicFileDto[], expectedCurrentTrackId: number) => {
      let didUpdate = false;
      set((prev) => {
        const update = computeReplacedQueueKeepingCurrent(prev, tracks, expectedCurrentTrackId);
        if (!update) {
          return prev;
        }
        didUpdate = true;
        return update;
      });
      if (didUpdate) {
        pendingNextShuffleCycle = null;
        playbackSync.scheduleSync();
        syncStandbyToNextTrack();
      }
    },

    togglePlay: () => {
      const { isPlaying, currentTrack } = get();
      if (!currentTrack) {
        return;
      }
      if (isPlaying) {
        get().pause();
        return;
      }
      resumeOrPlayCurrent();
    },

    pause: () => {
      audioEngine.setTransitioning(false);
      audioEngine.pauseActive();
      playbackSync.flushOnPauseIfDue();
    },

    resume: resumeOrPlayCurrent,

    seekTo: (timeInSeconds: number) => {
      if (isNaN(timeInSeconds)) {
        return;
      }
      const activeAudio = audioEngine.getActiveAudio();
      if (get().streamUrl && activeAudio.src) {
        activeAudio.currentTime = timeInSeconds;
      }
      set({ currentTime: timeInSeconds });
      syncMediaSessionPosition(activeAudio, true);
      playbackSync.scheduleSync();
    },

    setVolume: (volume: number) => {
      const safeVol = Math.max(0, Math.min(1, volume));
      audioEngine.setVolume(safeVol);
      audioEngine.setMuted(safeVol === 0);
      set({ volume: safeVol, isMuted: safeVol === 0 });
      saveVolumeLocally(safeVol);
      syncVolumeToServerDebounced(safeVol);
    },

    initVolumeFromUser: (volumePercent: number) => {
      const safeVol = Math.max(0, Math.min(100, volumePercent)) / 100;
      audioEngine.setVolume(safeVol);
      audioEngine.setMuted(safeVol === 0);
      set({ volume: safeVol, isMuted: safeVol === 0 });
      saveVolumeLocally(safeVol);
    },

    initPlaybackState: (state: PlaybackStateDto) => {
      // Do not interrupt playback if the user already started a track before restoration resolved
      if (get().isPlaying || get().isLoading) {
        return;
      }

      if (state.currentTrackId == null && state.queueTrackIds.length === 0) {
        return;
      }

      const trackMap = new Map(state.tracks.map((t) => [t.id, t]));
      const currentTrack =
        state.currentTrackId != null ? (trackMap.get(state.currentTrackId) ?? null) : null;
      const queue = state.queueTrackIds
        .map((id) => trackMap.get(id))
        .filter((t): t is MusicFileDto => Boolean(t));
      const shuffledQueue = state.shuffledTrackIds
        .map((id) => trackMap.get(id))
        .filter((t): t is MusicFileDto => Boolean(t));

      if (!currentTrack && queue.length === 0) {
        return;
      }

      const activeList = state.isShuffle && shuffledQueue.length > 0 ? shuffledQueue : queue;
      const safeQueueIndex =
        activeList.length > 0 ? Math.min(Math.max(0, state.queueIndex), activeList.length - 1) : -1;

      pendingNextShuffleCycle = null;
      activeStreamExpiresAtMs = null;
      audioEngine.stopAndResetAll();
      playbackSync.markSyncAnchor();
      const posSeconds = state.currentPositionMs / 1000;
      const durationSec = currentTrack?.durationMs ? currentTrack.durationMs / 1000 : 0;

      set({
        currentTrack,
        streamUrl: null,
        queue,
        shuffledQueue,
        queueSlotIds: queue.map(() => null),
        shuffledSlotIds: shuffledQueue.map(() => null),
        playbackContext: null,
        queueIndex: safeQueueIndex,
        isShuffle: state.isShuffle,
        repeatMode: state.repeatMode,
        currentTime: posSeconds,
        duration: durationSec,
        isPlaying: false,
        isLoading: false,
      });

      if (currentTrack) {
        resetMediaSessionSync();
        syncMediaSessionMetadata(currentTrack, () => get().currentTrack?.id);
        // Prefetch only the presigned URL (no audio bytes downloaded while preload='none')
        void getCachedOrFetchPlayUrlEntry(currentTrack.id).catch(() => {});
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
      playbackSync.scheduleSync();
      syncStandbyToNextTrack();
    },

    toggleShuffle: () => {
      pendingNextShuffleCycle = null;
      set(computeToggledShuffleState(get()));
      playbackSync.scheduleSync();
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
      set((prev) => ({
        queue: [...prev.queue, track],
        queueSlotIds: [...prev.queueSlotIds, null],
        shuffledQueue: prev.isShuffle ? [...prev.shuffledQueue, track] : prev.shuffledQueue,
        shuffledSlotIds: prev.isShuffle ? [...prev.shuffledSlotIds, null] : prev.shuffledSlotIds,
      }));
      playbackSync.scheduleSync();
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
        return {
          queue: [...prev.queue, ...newTracks],
          queueSlotIds: [...prev.queueSlotIds, ...nullSlots],
          shuffledQueue: prev.isShuffle
            ? [...prev.shuffledQueue, ...newTracks]
            : prev.shuffledQueue,
          shuffledSlotIds: prev.isShuffle
            ? [...prev.shuffledSlotIds, ...nullSlots]
            : prev.shuffledSlotIds,
        };
      });
      playbackSync.scheduleSync();
      syncStandbyToNextTrack();
      return { addedCount: newTracks.length, duplicateCount: 0 };
    },

    removeFromQueue: (index: number) => {
      pendingNextShuffleCycle = null;
      set((prev) => {
        const result = computeRemovedFromQueueState(prev, index);
        if (!result) {
          return prev;
        }
        if (result.removedCurrentTrack) {
          playSequenceCounter++;
          activeStreamExpiresAtMs = null;
          audioEngine.setTransitioning(false);
          audioEngine.stopActive();
          audioEngine.clearStandby();
          syncMediaSessionMetadata(null);
        }
        return result.update;
      });
      playbackSync.scheduleSync();
      syncStandbyToNextTrack();
    },

    clearQueue: () => {
      playSequenceCounter++;
      preloadRequestSeq++;
      preloadInFlightTrackId = null;
      pendingNextShuffleCycle = null;
      activeStreamExpiresAtMs = null;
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
      playbackSync.scheduleSync();
    },

    reorderQueue: (fromIndex: number, toIndex: number) => {
      pendingNextShuffleCycle = null;
      set((prev) => computeReorderedQueueState(prev, fromIndex, toIndex) ?? prev);
      playbackSync.scheduleSync();
      syncStandbyToNextTrack();
    },

    updateTrackInfo: (track: MusicFileDto) => {
      const { currentTrack, queue, shuffledQueue } = get();
      if (pendingNextShuffleCycle) {
        pendingNextShuffleCycle = {
          ...pendingNextShuffleCycle,
          queue: mapTrackAcrossQueues(pendingNextShuffleCycle.queue, track),
        };
      }
      const updatedCurrent =
        currentTrack?.id === track.id ? { ...currentTrack, ...track } : currentTrack;
      if (currentTrack?.id === track.id) {
        syncMediaSessionMetadata(updatedCurrent, () => get().currentTrack?.id);
      }
      set({
        queue: mapTrackAcrossQueues(queue, track),
        shuffledQueue: mapTrackAcrossQueues(shuffledQueue, track),
        currentTrack: updatedCurrent,
      });
    },

    invalidateTrackAudio: (track: MusicFileDto) => {
      invalidateCachedStreamUrl(track.id);
      const { currentTrack, queue, shuffledQueue } = get();
      const updatedQueue = mapTrackAcrossQueues(queue, track);
      const updatedShuffled = mapTrackAcrossQueues(shuffledQueue, track);
      if (pendingNextShuffleCycle) {
        pendingNextShuffleCycle = {
          ...pendingNextShuffleCycle,
          queue: mapTrackAcrossQueues(pendingNextShuffleCycle.queue, track),
        };
      }
      const isCurrentTarget = currentTrack?.id === track.id;
      const updatedCurrent = isCurrentTarget ? { ...currentTrack, ...track } : currentTrack;

      if (audioEngine.getStandbyState().trackId === track.id) {
        audioEngine.clearStandby();
      }

      if (isCurrentTarget) {
        playSequenceCounter++;
        activeStreamExpiresAtMs = null;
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
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      const state = usePlayerStore.getState();
      if (state.isPlaying && state.currentTrack) {
        ensureNextTrackPreloaded({ forceRefreshIfExpired: true });
      }
      playbackSync.flushOnBackgroundOrExit();
    }
  });

  window.addEventListener('pagehide', playbackSync.flushOnBackgroundOrExit);
}
