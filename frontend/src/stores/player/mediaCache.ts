import type { MusicFileDto, PlayUrlResult } from '../../types/music';
import { musicApi } from '../../api/musicApi';

// In-memory stream URL cache to minimize transition delay & network latency
export const STREAM_URL_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes

interface CachedStreamUrl {
  playUrl: string;
  durationMs?: number | null;
  cachedAt: number;
}

const streamUrlCache = new Map<number, CachedStreamUrl>();

export const getCachedStreamUrl = (trackId: number): PlayUrlResult | null => {
  const cached = streamUrlCache.get(trackId);
  if (cached && Date.now() - cached.cachedAt < STREAM_URL_CACHE_TTL_MS) {
    return { playUrl: cached.playUrl, durationMs: cached.durationMs ?? null };
  }
  return null;
};

export const invalidateCachedStreamUrl = (trackId: number): void => {
  streamUrlCache.delete(trackId);
};

export const getCachedOrFetchPlayUrl = async (trackId: number): Promise<PlayUrlResult> => {
  const cached = getCachedStreamUrl(trackId);
  if (cached) {
    return cached;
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

export const getCachedArtworkUrl = (trackId: number): string | null | undefined => {
  const cached = artworkUrlCache.get(trackId);
  if (cached && Date.now() - cached.cachedAt < ARTWORK_URL_CACHE_TTL_MS) {
    return cached.artworkUrl;
  }
  return undefined;
};

export const cacheArtworkUrl = (trackId: number, url: string | null): void => {
  artworkUrlCache.set(trackId, {
    artworkUrl: url,
    cachedAt: Date.now(),
  });
};

export const prefetchTrackArtwork = (track: MusicFileDto): void => {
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
