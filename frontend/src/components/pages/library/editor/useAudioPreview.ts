import { useCallback, useEffect, useRef, useState } from 'react';

export interface UseAudioPreviewOptions {
  previewUrl: string | null;
  startMs: number;
  endMs: number;
  gainDb: number;
  fadeInMs: number;
  fadeOutMs: number;
  baseVolume?: number;
}

export interface UseAudioPreviewResult {
  isPlaying: boolean;
  isLooping: boolean;
  currentMs: number;
  isBoostSupported: boolean;
  previewError: string | null;
  toggleLoop: () => void;
  togglePlay: () => Promise<void>;
  pause: () => void;
  seekToMs: (ms: number) => void;
}

export function useAudioPreview({
  previewUrl,
  startMs,
  endMs,
  gainDb,
  fadeInMs,
  fadeOutMs,
  baseVolume = 1,
}: UseAudioPreviewOptions): UseAudioPreviewResult {
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLooping, setIsLooping] = useState(false);
  const [rawCurrentMs, setRawCurrentMs] = useState(startMs);
  const [isBoostSupported, setIsBoostSupported] = useState(true);
  const [errorState, setErrorState] = useState<{ url: string; message: string } | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const limiterNodeRef = useRef<DynamicsCompressorNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const endStopTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isCorsFallbackRef = useRef(false);

  const startMsRef = useRef(startMs);
  const endMsRef = useRef(endMs);
  const gainDbRef = useRef(gainDb);
  const fadeInMsRef = useRef(fadeInMs);
  const fadeOutMsRef = useRef(fadeOutMs);
  const baseVolumeRef = useRef(baseVolume);
  const isLoopingRef = useRef(isLooping);

  useEffect(() => {
    startMsRef.current = startMs;
    endMsRef.current = endMs;
    gainDbRef.current = gainDb;
    fadeInMsRef.current = fadeInMs;
    fadeOutMsRef.current = fadeOutMs;
    baseVolumeRef.current = baseVolume;
    isLoopingRef.current = isLooping;
  }, [startMs, endMs, gainDb, fadeInMs, fadeOutMs, baseVolume, isLooping]);

  const computeEffectiveMultiplier = useCallback((posMs: number) => {
    const start = startMsRef.current;
    const end = endMsRef.current;
    const fadeIn = fadeInMsRef.current;
    const fadeOut = fadeOutMsRef.current;

    let envelope = 1;
    if (fadeIn > 0) {
      const elapsed = posMs - start;
      if (elapsed < fadeIn) {
        envelope = Math.min(envelope, Math.max(0, elapsed / fadeIn));
      }
    }
    if (fadeOut > 0) {
      const remaining = end - posMs;
      if (remaining < fadeOut) {
        envelope = Math.min(envelope, Math.max(0, remaining / fadeOut));
      }
    }

    const linearGain = Math.pow(10, gainDbRef.current / 20);
    return { linearGain, envelope };
  }, []);

  const applyGainAtPosition = useCallback(
    (posMs: number) => {
      const audio = audioRef.current;
      if (!audio) {
        return;
      }
      const { linearGain, envelope } = computeEffectiveMultiplier(posMs);
      const gainNode = gainNodeRef.current;

      if (gainNode && audioCtxRef.current && !isCorsFallbackRef.current) {
        const targetGain = Math.min(
          4.0,
          Math.max(0, linearGain * envelope * baseVolumeRef.current),
        );
        gainNode.gain.setTargetAtTime(targetGain, audioCtxRef.current.currentTime, 0.015);
        audio.volume = 1;
      } else {
        audio.volume = Math.min(1, Math.max(0, linearGain * envelope * baseVolumeRef.current));
      }
    },
    [computeEffectiveMultiplier],
  );

  const stopLoop = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (endStopTimeoutRef.current !== null) {
      clearTimeout(endStopTimeoutRef.current);
      endStopTimeoutRef.current = null;
    }
  }, []);

  useEffect(() => {
    const cleanupAudio = () => {
      stopLoop();
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.removeAttribute('src');
        audioRef.current.load();
        audioRef.current = null;
      }
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
      gainNodeRef.current = null;
      limiterNodeRef.current = null;
      isCorsFallbackRef.current = false;
    };

    cleanupAudio();
    if (!previewUrl) {
      return cleanupAudio;
    }

    let disposed = false;

    const mountAudio = (url: string, withCors: boolean) => {
      if (disposed) {
        return;
      }

      const audio = new Audio();
      audio.preload = 'auto';
      if (withCors) {
        audio.crossOrigin = 'anonymous';
      }
      audio.src = url;
      audioRef.current = audio;

      if (withCors && typeof window !== 'undefined') {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          try {
            const ctx = new AudioCtx();
            const source = ctx.createMediaElementSource(audio);
            const gainNode = ctx.createGain();

            // Match backend FFmpeg alimiter (limit=0.98 ~ -0.175dB) to prevent harsh digital clipping on +dB preview
            if (typeof ctx.createDynamicsCompressor === 'function') {
              const limiter = ctx.createDynamicsCompressor();
              limiter.threshold.value = -0.2;
              limiter.knee.value = 0;
              limiter.ratio.value = 20;
              limiter.attack.value = 0.003;
              limiter.release.value = 0.05;
              source.connect(gainNode);
              gainNode.connect(limiter);
              limiter.connect(ctx.destination);
              limiterNodeRef.current = limiter;
            } else {
              source.connect(gainNode);
              gainNode.connect(ctx.destination);
            }

            audioCtxRef.current = ctx;
            gainNodeRef.current = gainNode;
            isCorsFallbackRef.current = false;
            setIsBoostSupported(true);
          } catch {
            isCorsFallbackRef.current = true;
            setIsBoostSupported(false);
          }
        } else {
          isCorsFallbackRef.current = true;
          setIsBoostSupported(false);
        }
      } else {
        isCorsFallbackRef.current = true;
        setIsBoostSupported(false);
      }

      audio.addEventListener('error', () => {
        if (disposed) {
          return;
        }
        if (withCors && !isCorsFallbackRef.current) {
          // Retry without crossOrigin so playback still works even if R2 CORS headers are absent
          cleanupAudio();
          mountAudio(url, false);
          return;
        }
        setErrorState({ url, message: '미리듣기 오디오를 불러오지 못했습니다.' });
        setIsPlaying(false);
        stopLoop();
      });

      audio.addEventListener('ended', () => {
        if (disposed) {
          return;
        }
        if (isLoopingRef.current) {
          audio.currentTime = startMsRef.current / 1000;
          setRawCurrentMs(startMsRef.current);
          audio.play().catch(() => {
            setIsPlaying(false);
          });
        } else {
          setIsPlaying(false);
          setRawCurrentMs(startMsRef.current);
          stopLoop();
        }
      });
    };

    mountAudio(previewUrl, true);

    return () => {
      disposed = true;
      cleanupAudio();
      setIsPlaying(false);
    };
  }, [previewUrl, stopLoop]);

  const currentMs = Math.max(startMs, Math.min(endMs, rawCurrentMs));

  // Re-apply gain immediately when slider moves
  useEffect(() => {
    applyGainAtPosition(currentMs);
  }, [gainDb, fadeInMs, fadeOutMs, baseVolume, applyGainAtPosition, currentMs]);

  const finishAtEndBoundary = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) {
      return;
    }
    if (isLoopingRef.current) {
      audio.currentTime = startMsRef.current / 1000;
      setRawCurrentMs(startMsRef.current);
      applyGainAtPosition(startMsRef.current);
      return;
    }

    audio.pause();
    audio.currentTime = startMsRef.current / 1000;
    setRawCurrentMs(startMsRef.current);
    setIsPlaying(false);
    stopLoop();
  }, [applyGainAtPosition, stopLoop]);

  const startMonitorLoop = useCallback(() => {
    stopLoop();
    const tick = () => {
      const audio = audioRef.current;
      if (!audio || audio.paused) {
        return;
      }

      const posMs = audio.currentTime * 1000;
      const remainingMs = endMsRef.current - posMs;

      if (remainingMs <= 0) {
        finishAtEndBoundary();
        if (!isLoopingRef.current) {
          return;
        }
      } else if (remainingMs <= 22 && !isLoopingRef.current && endStopTimeoutRef.current === null) {
        // Schedule sub-frame stop right at endMs to avoid ~16ms rAF overshoot
        setRawCurrentMs(posMs);
        applyGainAtPosition(posMs);
        endStopTimeoutRef.current = setTimeout(
          () => {
            endStopTimeoutRef.current = null;
            finishAtEndBoundary();
          },
          Math.max(0, remainingMs),
        );
        return;
      } else {
        setRawCurrentMs(posMs);
        applyGainAtPosition(posMs);
      }

      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }, [applyGainAtPosition, finishAtEndBoundary, stopLoop]);

  const pause = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
    }
    stopLoop();
    setIsPlaying(false);
  }, [stopLoop]);

  const seekToMs = useCallback(
    (ms: number) => {
      const clamped = Math.max(startMsRef.current, Math.min(endMsRef.current, ms));
      setRawCurrentMs(clamped);
      if (audioRef.current) {
        audioRef.current.currentTime = clamped / 1000;
      }
      applyGainAtPosition(clamped);
    },
    [applyGainAtPosition],
  );

  const startPlaybackFrom = useCallback(
    async (targetMs: number) => {
      const audio = audioRef.current;
      if (!audio || !previewUrl) {
        return;
      }

      setErrorState(null);
      if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
        try {
          await audioCtxRef.current.resume();
        } catch {
          // Ignore resume failure
        }
      }

      const clamped = Math.max(startMsRef.current, Math.min(endMsRef.current, targetMs));
      audio.currentTime = clamped / 1000;
      setRawCurrentMs(clamped);
      applyGainAtPosition(clamped);

      try {
        await audio.play();
        setIsPlaying(true);
        startMonitorLoop();
      } catch {
        setIsPlaying(false);
        setErrorState({ url: previewUrl, message: '미리듣기 재생을 시작할 수 없습니다.' });
      }
    },
    [applyGainAtPosition, previewUrl, startMonitorLoop],
  );

  const togglePlay = useCallback(async () => {
    const audio = audioRef.current;
    if (!audio || !previewUrl) {
      return;
    }

    if (!audio.paused) {
      pause();
      return;
    }

    const posMs = audio.currentTime * 1000;
    const targetMs =
      posMs < startMsRef.current || posMs >= endMsRef.current - 50 ? startMsRef.current : posMs;
    await startPlaybackFrom(targetMs);
  }, [pause, previewUrl, startPlaybackFrom]);

  const toggleLoop = useCallback(() => {
    setIsLooping((prev) => !prev);
  }, []);

  const previewError = errorState && errorState.url === previewUrl ? errorState.message : null;

  return {
    isPlaying,
    isLooping,
    currentMs,
    isBoostSupported,
    previewError,
    toggleLoop,
    togglePlay,
    pause,
    seekToMs,
  };
}
