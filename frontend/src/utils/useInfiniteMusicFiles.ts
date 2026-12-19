import { useCallback, useEffect, useMemo, useRef } from 'react';
import { keepPreviousData, useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { musicApi } from '../api/musicApi';
import type { MusicFileDto } from '../types/music';
import { useDebounce } from './useDebounce';

export interface UseInfiniteMusicFilesOptions {
  searchQuery: string;
  pageSize?: number;
  debounceMs?: number;
  rootMargin?: string;
  useScrollContainerRoot?: boolean;
}

export function useInfiniteMusicFiles({
  searchQuery,
  pageSize = 50,
  debounceMs = 250,
  rootMargin = '250px 0px',
  useScrollContainerRoot = false,
}: UseInfiniteMusicFilesOptions) {
  const loadMoreRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const queryClient = useQueryClient();

  const debouncedSearch = useDebounce(searchQuery, debounceMs);
  const normalizedSearch = debouncedSearch.trim();

  const {
    data: infiniteData,
    isLoading,
    isRefetching,
    refetch,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
  } = useInfiniteQuery({
    queryKey: ['music-files', 'infinite', pageSize, normalizedSearch],
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      musicApi.listMusicFiles(
        pageParam,
        pageSize,
        'title,asc',
        normalizedSearch || undefined,
        pageParam === 0,
      ),
    getNextPageParam: (lastPage) => (lastPage.last ? undefined : lastPage.number + 1),
    placeholderData: keepPreviousData,
  });

  const tracks = useMemo(() => {
    if (!infiniteData) return [];
    const seen = new Set<number>();
    const merged: MusicFileDto[] = [];
    for (const page of infiniteData.pages) {
      for (const item of page.content) {
        if (!seen.has(item.id)) {
          seen.add(item.id);
          merged.push(item);
        }
      }
    }
    return merged;
  }, [infiniteData]);

  const totalTrackCount = infiniteData?.pages[0]?.totalElements ?? tracks.length;

  const ensureAllTracks = useCallback(async (): Promise<MusicFileDto[]> => {
    if (!hasNextPage) {
      return tracks;
    }

    return queryClient.ensureQueryData({
      queryKey: ['music-files', 'all', normalizedSearch],
      queryFn: () => musicApi.listAllMusicFiles('title,asc', normalizedSearch || undefined),
    });
  }, [hasNextPage, tracks, queryClient, normalizedSearch]);

  useEffect(() => {
    const sentinel = loadMoreRef.current;
    if (!sentinel || !hasNextPage || isFetchingNextPage || isFetchNextPageError) {
      return;
    }

    const root = useScrollContainerRoot ? scrollContainerRef.current : null;
    if (useScrollContainerRoot && !root) {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          fetchNextPage();
        }
      },
      { root, rootMargin },
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
    fetchNextPage,
    tracks.length,
    rootMargin,
    useScrollContainerRoot,
  ]);

  return {
    tracks,
    totalTrackCount,
    normalizedSearch,
    isLoading,
    isRefetching,
    refetch,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
    ensureAllTracks,
    loadMoreRef,
    scrollContainerRef,
  };
}
