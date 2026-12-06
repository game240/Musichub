import type { MusicFileDto } from '../../types/music';
import { musicApi } from '../../api/musicApi';
import { cacheArtworkUrl, getCachedArtworkUrl } from './mediaCache';

export interface MediaSessionActionDelegates {
  resume: () => void;
  pause: () => void;
  playPrev: () => void;
  playNext: () => void;
  seekTo: (timeInSeconds: number) => void;
  getActiveAudio: () => HTMLAudioElement;
}

let lastMediaSessionSyncTime = 0;
let lastMediaSessionSyncPosition = 0;

export const resetMediaSessionSync = (): void => {
  lastMediaSessionSyncTime = 0;
  lastMediaSessionSyncPosition = 0;
};

export const syncMediaSessionMetadata = (
  track: MusicFileDto | null,
  getCurrentTrackId?: () => number | undefined,
): void => {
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

export const syncMediaSessionPlaybackState = (isPlaying: boolean): void => {
  if (typeof window === 'undefined' || !('mediaSession' in navigator)) {
    return;
  }
  navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
};

export const syncMediaSessionPosition = (activeAudio: HTMLAudioElement, force = false): void => {
  if (
    typeof window === 'undefined' ||
    !('mediaSession' in navigator) ||
    !('setPositionState' in navigator.mediaSession)
  ) {
    return;
  }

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

export const registerMediaSessionActionHandlers = (
  delegates: MediaSessionActionDelegates,
): void => {
  if (typeof window === 'undefined' || !('mediaSession' in navigator)) {
    return;
  }

  const actions: [MediaSessionAction, MediaSessionActionHandler][] = [
    ['play', () => delegates.resume()],
    ['pause', () => delegates.pause()],
    ['previoustrack', () => delegates.playPrev()],
    ['nexttrack', () => delegates.playNext()],
    [
      'seekto',
      (details) => {
        if (details.seekTime !== undefined && !isNaN(details.seekTime)) {
          delegates.seekTo(details.seekTime);
        }
      },
    ],
    [
      'seekbackward',
      (details) => {
        const skip = details.seekOffset || 10;
        delegates.seekTo(Math.max(0, delegates.getActiveAudio().currentTime - skip));
      },
    ],
    [
      'seekforward',
      (details) => {
        const skip = details.seekOffset || 10;
        const activeAudio = delegates.getActiveAudio();
        const dur = activeAudio.duration;
        const target = activeAudio.currentTime + skip;
        delegates.seekTo(dur > 0 && !isNaN(dur) ? Math.min(dur, target) : target);
      },
    ],
    ['stop', () => delegates.pause()],
  ];

  for (const [action, handler] of actions) {
    try {
      navigator.mediaSession.setActionHandler(action, handler);
    } catch {
      // Ignore unsupported optional actions in specific browsers
    }
  }
};
