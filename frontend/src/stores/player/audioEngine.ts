export type StandbyStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface StandbyPreloadState {
  trackId: number | null;
  playUrl: string | null;
  durationMs: number | null;
  loadedAt: number;
  expiresAtMs: number | null;
  status: StandbyStatus;
  readyState: number;
}

export interface AudioEngineHandlers {
  onTimeUpdate: (audio: HTMLAudioElement) => void;
  onDurationChange: (audio: HTMLAudioElement) => void;
  onLoadedMetadata: (audio: HTMLAudioElement) => void;
  onWaiting: (audio: HTMLAudioElement) => void;
  onPlaying: (audio: HTMLAudioElement) => void;
  onPlay: (audio: HTMLAudioElement) => void;
  onPause: (audio: HTMLAudioElement) => void;
  onSeeked: (audio: HTMLAudioElement) => void;
  onEnded: (audio: HTMLAudioElement) => void;
  onError: (audio: HTMLAudioElement) => void;
}

// 10ms 8kHz 16-bit mono silent PCM WAV used solely to unlock the standby <audio> element
// inside a synchronous user-gesture stack (required by iOS Safari/WebKit for background play()).
const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRsQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YaAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

export interface PlayerAudioEngine {
  getActiveAudio: () => HTMLAudioElement;
  getStandbyState: () => StandbyPreloadState;
  unlockStandbyAudio: () => void;
  markActiveUnlocked: () => void;
  setVolume: (volume: number) => void;
  setMuted: (muted: boolean) => void;
  setTransitioning: (transitioning: boolean) => void;
  isTransitioning: () => boolean;
  pauseActive: () => void;
  stopActive: () => void;
  stopAndResetActive: () => void;
  stopAndResetAll: () => void;
  preloadStandby: (
    trackId: number,
    playUrl: string,
    durationMs?: number | null,
    expiresAtMs?: number | null,
  ) => void;
  clearStandby: () => void;
  swapToStandby: () => { activeAudio: HTMLAudioElement; previousAudio: HTMLAudioElement };
  resetInactiveAudio: (audio: HTMLAudioElement) => void;
}

export function createPlayerAudioEngine(
  initialVolume: number,
  handlers: AudioEngineHandlers,
): PlayerAudioEngine {
  const elements: [HTMLAudioElement, HTMLAudioElement] = [new Audio(), new Audio()];
  const unlocked: [boolean, boolean] = [false, false];
  const unlockInProgress: [boolean, boolean] = [false, false];

  let activeIndex: 0 | 1 = 0;
  let currentVolume = initialVolume;
  let currentMuted = initialVolume === 0;
  let transitioning = false;

  let standbyTrackId: number | null = null;
  let standbyPlayUrl: string | null = null;
  let standbyDurationMs: number | null = null;
  let standbyLoadedAt = 0;
  let standbyExpiresAtMs: number | null = null;
  let standbyStatus: StandbyStatus = 'idle';

  for (const el of elements) {
    // Start with 'none' so restored sessions do not eagerly download audio until the user hits play;
    // switched to 'auto' when active playback or standby preloading begins.
    el.preload = 'none';
    el.volume = currentVolume;
    el.muted = currentMuted;
  }

  // Set audioSession playback mode on iOS Safari (16.4+) to prevent lockscreen audio cut-offs
  if (typeof window !== 'undefined' && 'audioSession' in navigator) {
    try {
      (navigator as unknown as { audioSession: { type: string } }).audioSession.type = 'playback';
    } catch {
      // Ignore unsupported browser environments
    }
  }

  const getStandbyIndex = (): 0 | 1 => (activeIndex === 0 ? 1 : 0);

  const resetStandbyMetadata = () => {
    standbyTrackId = null;
    standbyPlayUrl = null;
    standbyDurationMs = null;
    standbyLoadedAt = 0;
    standbyExpiresAtMs = null;
    standbyStatus = 'idle';
  };

  const resetElement = (el: HTMLAudioElement) => {
    el.pause();
    el.removeAttribute('src');
    el.load();
  };

  const syncElementVolume = (el: HTMLAudioElement) => {
    el.volume = currentVolume;
    el.muted = currentMuted;
  };

  elements.forEach((audio, index) => {
    audio.addEventListener('timeupdate', () => {
      if (index === activeIndex) {
        handlers.onTimeUpdate(audio);
      }
    });

    audio.addEventListener('durationchange', () => {
      if (index === activeIndex) {
        handlers.onDurationChange(audio);
      }
    });

    audio.addEventListener('loadedmetadata', () => {
      if (index === activeIndex) {
        handlers.onLoadedMetadata(audio);
      }
    });

    audio.addEventListener('waiting', () => {
      if (index === activeIndex) {
        handlers.onWaiting(audio);
      }
    });

    audio.addEventListener('playing', () => {
      if (index === activeIndex) {
        unlocked[index] = true;
        handlers.onPlaying(audio);
      }
    });

    audio.addEventListener('play', () => {
      if (index === activeIndex) {
        handlers.onPlay(audio);
      }
    });

    audio.addEventListener('pause', () => {
      if (index === activeIndex) {
        handlers.onPause(audio);
      }
    });

    audio.addEventListener('seeked', () => {
      if (index === activeIndex) {
        handlers.onSeeked(audio);
      }
    });

    audio.addEventListener('ended', () => {
      if (index === activeIndex) {
        handlers.onEnded(audio);
      }
    });

    audio.addEventListener('canplay', () => {
      if (index !== activeIndex && standbyTrackId !== null) {
        standbyStatus = 'ready';
      }
    });

    audio.addEventListener('canplaythrough', () => {
      if (index !== activeIndex && standbyTrackId !== null) {
        standbyStatus = 'ready';
      }
    });

    audio.addEventListener('error', () => {
      if (index === activeIndex) {
        handlers.onError(audio);
      } else if (standbyTrackId !== null && !unlockInProgress[index]) {
        standbyStatus = 'error';
      }
    });
  });

  return {
    getActiveAudio: () => elements[activeIndex],

    getStandbyState: () => {
      const standbyEl = elements[getStandbyIndex()];
      return {
        trackId: standbyTrackId,
        playUrl: standbyPlayUrl,
        durationMs: standbyDurationMs,
        loadedAt: standbyLoadedAt,
        expiresAtMs: standbyExpiresAtMs,
        status: standbyStatus,
        readyState: standbyEl.readyState,
      };
    },

    unlockStandbyAudio: () => {
      if (typeof window === 'undefined') {
        return;
      }
      const standbyIdx = getStandbyIndex();
      if (unlocked[standbyIdx] || unlockInProgress[standbyIdx] || standbyTrackId !== null) {
        return;
      }

      const standbyEl = elements[standbyIdx];
      unlockInProgress[standbyIdx] = true;
      standbyEl.muted = true;
      standbyEl.src = SILENT_WAV_DATA_URI;

      try {
        const playResult = standbyEl.play();
        if (playResult && typeof playResult.then === 'function') {
          playResult
            .then(() => {
              unlocked[standbyIdx] = true;
              unlockInProgress[standbyIdx] = false;
              if (activeIndex !== standbyIdx && standbyTrackId === null) {
                resetElement(standbyEl);
              }
              syncElementVolume(standbyEl);
            })
            .catch(() => {
              unlockInProgress[standbyIdx] = false;
              if (activeIndex !== standbyIdx && standbyTrackId === null) {
                resetElement(standbyEl);
              }
              syncElementVolume(standbyEl);
            });
        } else {
          unlocked[standbyIdx] = true;
          unlockInProgress[standbyIdx] = false;
          if (activeIndex !== standbyIdx && standbyTrackId === null) {
            resetElement(standbyEl);
          }
          syncElementVolume(standbyEl);
        }
      } catch {
        unlockInProgress[standbyIdx] = false;
        if (activeIndex !== standbyIdx && standbyTrackId === null) {
          resetElement(standbyEl);
        }
        syncElementVolume(standbyEl);
      }
    },

    markActiveUnlocked: () => {
      unlocked[activeIndex] = true;
    },

    setVolume: (volume: number) => {
      currentVolume = volume;
      for (const el of elements) {
        el.volume = volume;
      }
    },

    setMuted: (muted: boolean) => {
      currentMuted = muted;
      for (const el of elements) {
        el.muted = muted;
      }
    },

    setTransitioning: (value: boolean) => {
      transitioning = value;
    },

    isTransitioning: () => transitioning,

    pauseActive: () => {
      elements[activeIndex].pause();
    },

    stopActive: () => {
      const active = elements[activeIndex];
      active.pause();
      active.currentTime = 0;
    },

    stopAndResetActive: () => {
      resetElement(elements[activeIndex]);
    },

    stopAndResetAll: () => {
      resetStandbyMetadata();
      for (const el of elements) {
        resetElement(el);
      }
    },

    preloadStandby: (
      trackId: number,
      playUrl: string,
      durationMs?: number | null,
      expiresAtMs?: number | null,
    ) => {
      const standbyIdx = getStandbyIndex();
      const standbyEl = elements[standbyIdx];
      unlockInProgress[standbyIdx] = false;

      standbyTrackId = trackId;
      standbyPlayUrl = playUrl;
      standbyDurationMs = durationMs ?? null;
      standbyLoadedAt = Date.now();
      standbyExpiresAtMs = expiresAtMs ?? null;
      standbyStatus = 'loading';

      syncElementVolume(standbyEl);
      standbyEl.preload = 'auto';
      standbyEl.src = playUrl;
      standbyEl.currentTime = 0;
      standbyEl.load();
    },

    clearStandby: () => {
      const standbyIdx = getStandbyIndex();
      resetStandbyMetadata();
      if (!unlockInProgress[standbyIdx]) {
        resetElement(elements[standbyIdx]);
      }
    },

    swapToStandby: () => {
      const prevIdx = activeIndex;
      const nextIdx = getStandbyIndex();
      activeIndex = nextIdx;
      resetStandbyMetadata();

      const activeAudio = elements[nextIdx];
      const previousAudio = elements[prevIdx];
      syncElementVolume(activeAudio);
      activeAudio.preload = 'auto';

      return { activeAudio, previousAudio };
    },

    resetInactiveAudio: (audio: HTMLAudioElement) => {
      if (audio === elements[activeIndex]) {
        return;
      }
      resetElement(audio);
    },
  };
}
