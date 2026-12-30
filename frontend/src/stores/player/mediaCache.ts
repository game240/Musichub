import type { MusicFileDto, PlayUrlResult } from '../../types/music';
import { musicApi } from '../../api/musicApi';

// In-memory stream URL cache to minimize transition delay & network latency
export const STREAM_URL_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes fallback TTL
const STREAM_URL_EXPIRY_SKEW_SECONDS = 60;

export interface CachedStreamEntry {
  playUrl: string;
  durationMs: number | null;
  expiresAtMs: number;
}

const streamUrlCache = new Map<number, CachedStreamEntry>();
const inFlightPlayUrlRequests = new Map<number, Promise<CachedStreamEntry>>();

const computeExpiresAtMs = (expiresInSeconds?: number | null): number => {
  if (typeof expiresInSeconds === 'number' && expiresInSeconds > 0) {
    const skewSec =
      expiresInSeconds > STREAM_URL_EXPIRY_SKEW_SECONDS * 2
        ? STREAM_URL_EXPIRY_SKEW_SECONDS
        : Math.floor(expiresInSeconds * 0.2);
    return Date.now() + Math.max(1, expiresInSeconds - skewSec) * 1000;
  }
  return Date.now() + STREAM_URL_CACHE_TTL_MS;
};

export const isStreamUrlExpired = (expiresAtMs: number | null | undefined): boolean => {
  return typeof expiresAtMs === 'number' && Date.now() >= expiresAtMs;
};

export const getCachedStreamEntry = (trackId: number): CachedStreamEntry | null => {
  const cached = streamUrlCache.get(trackId);
  if (cached && !isStreamUrlExpired(cached.expiresAtMs)) {
    return cached;
  }
  if (cached) {
    streamUrlCache.delete(trackId);
  }
  return null;
};

export const getCachedStreamUrl = (trackId: number): PlayUrlResult | null => {
  const cached = getCachedStreamEntry(trackId);
  if (!cached) {
    return null;
  }
  return { playUrl: cached.playUrl, durationMs: cached.durationMs };
};

export const invalidateCachedStreamUrl = (trackId: number): void => {
  streamUrlCache.delete(trackId);
  inFlightPlayUrlRequests.delete(trackId);
};

export const getCachedOrFetchPlayUrlEntry = async (trackId: number): Promise<CachedStreamEntry> => {
  const cached = getCachedStreamEntry(trackId);
  if (cached) {
    return cached;
  }

  const existingRequest = inFlightPlayUrlRequests.get(trackId);
  if (existingRequest) {
    return existingRequest;
  }

  const requestPromise = musicApi
    .getPlayUrl(trackId)
    .then((result) => {
      const entry: CachedStreamEntry = {
        playUrl: result.playUrl,
        durationMs: result.durationMs ?? null,
        expiresAtMs: computeExpiresAtMs(result.expiresInSeconds),
      };
      if (inFlightPlayUrlRequests.get(trackId) === requestPromise) {
        streamUrlCache.set(trackId, entry);
      }
      return entry;
    })
    .finally(() => {
      if (inFlightPlayUrlRequests.get(trackId) === requestPromise) {
        inFlightPlayUrlRequests.delete(trackId);
      }
    });

  inFlightPlayUrlRequests.set(trackId, requestPromise);
  return requestPromise;
};

export const getCachedOrFetchPlayUrl = async (trackId: number): Promise<PlayUrlResult> => {
  const entry = await getCachedOrFetchPlayUrlEntry(trackId);
  return { playUrl: entry.playUrl, durationMs: entry.durationMs };
};

// In-memory artwork URL cache to avoid redundant network calls and mid-song metadata reloads
const ARTWORK_URL_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

interface CachedArtworkUrl {
  artworkUrl: string | null;
  cachedAt: number;
}

const artworkUrlCache = new Map<number, CachedArtworkUrl>();
const inFlightArtworkUrlRequests = new Map<number, Promise<string | null>>();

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

export const getCachedOrFetchArtworkUrl = async (trackId: number): Promise<string | null> => {
  const cached = getCachedArtworkUrl(trackId);
  if (cached !== undefined) {
    return cached;
  }

  const existingRequest = inFlightArtworkUrlRequests.get(trackId);
  if (existingRequest) {
    return existingRequest;
  }

  const requestPromise = musicApi
    .getArtworkUrl(trackId)
    .then((url) => {
      cacheArtworkUrl(trackId, url);
      return url;
    })
    .finally(() => {
      if (inFlightArtworkUrlRequests.get(trackId) === requestPromise) {
        inFlightArtworkUrlRequests.delete(trackId);
      }
    });

  inFlightArtworkUrlRequests.set(trackId, requestPromise);
  return requestPromise;
};

export const prefetchTrackArtwork = (track: MusicFileDto): void => {
  if (!track.artworkUrl && track.hasArtwork) {
    void getCachedOrFetchArtworkUrl(track.id).catch(() => {});
  }
};
