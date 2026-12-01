import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { musicApi } from '../../../../api/musicApi';
import type { MusicFileDto } from '../../../../types/music';

export const RECENTLY_PLAYED_QUERY_KEY = ['recently-played'];

export function useRecentlyPlayed(limit: number = 30) {
  const queryClient = useQueryClient();

  const query = useQuery<MusicFileDto[]>({
    queryKey: [...RECENTLY_PLAYED_QUERY_KEY, limit],
    queryFn: () => musicApi.getRecentlyPlayed(limit),
    staleTime: 1000 * 30,
  });

  useEffect(() => {
    const handleTrackPlayed = () => {
      queryClient.invalidateQueries({ queryKey: RECENTLY_PLAYED_QUERY_KEY });
    };

    window.addEventListener('musichub:track-played', handleTrackPlayed);
    return () => {
      window.removeEventListener('musichub:track-played', handleTrackPlayed);
    };
  }, [queryClient]);

  return query;
}
