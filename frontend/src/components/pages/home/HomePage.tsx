import React, { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { musicApi } from '../../../api/musicApi';
import type { MusicFileDto } from '../../../types/music';
import { usePlayerStore } from '../../../stores/playerStore';
import { useAuthStore } from '../../../stores/authStore';
import { toast } from '../../../stores/toastStore';
import { RecentlyPlayedCompactGrid } from './recent/RecentlyPlayedCompactGrid';
import { useRecentlyPlayed } from './recent/useRecentlyPlayed';
import { VinylCollectionCard } from './cards/VinylCollectionCard';
import { HomePlaylistsPlaceholder } from './cards/HomePlaylistsPlaceholder';

export interface HomePageProps {
  onNavigateLibrary: () => void;
  onNavigateExtraction?: () => void;
}

export const HomePage: React.FC<HomePageProps> = ({ onNavigateLibrary }) => {
  const { user } = useAuthStore();
  const { currentTrack, isPlaying, playTrack, addToQueue } = usePlayerStore();

  // Query library tracks (to compute total track count and preview artwork images)
  const { data: pageData } = useQuery({
    queryKey: ['music-files'],
    queryFn: () => musicApi.listMusicFiles(0, 100),
  });

  const tracks = useMemo(() => {
    return pageData?.content || [];
  }, [pageData?.content]);

  // Extract up to 3 artwork URLs for the vinyl stack card preview
  const recentArtworks = useMemo(() => {
    return tracks
      .map((t) => t.artworkUrl)
      .filter((url): url is string => Boolean(url))
      .slice(0, 3);
  }, [tracks]);

  // Query recently played tracks (strictly capped at 8)
  const { data: rawRecentlyPlayed = [], isLoading: isRecentLoading } = useRecentlyPlayed(8);
  const recentlyPlayedTracks = useMemo(() => rawRecentlyPlayed.slice(0, 8), [rawRecentlyPlayed]);

  const handlePlayTrack = (track: MusicFileDto, playlist?: MusicFileDto[]) => {
    playTrack(track, playlist || recentlyPlayedTracks);
  };

  const handleAddToQueue = (track: MusicFileDto) => {
    const { added } = addToQueue(track);
    if (!added) {
      toast.info('이미 재생목록에 있는 곡입니다.');
    } else {
      toast.success('재생목록에 추가했습니다.');
    }
  };

  const handlePlayAllRecent = () => {
    if (recentlyPlayedTracks.length === 0) return;
    playTrack(recentlyPlayedTracks[0], { playlist: recentlyPlayedTracks, targetIndex: 0 });
    toast.success(`최근 들은 곡 ${recentlyPlayedTracks.length}곡을 재생합니다.`);
  };

  return (
    <div className="flex flex-col gap-6 animate-fade-in">
      {/* Bento Grid Layout:
          Row 1: [col-span-1 lg:col-span-2] -> Recently Played Tracks (Wide)
          Row 2: [col-span-1] -> Playlists (Placeholder) & [col-span-1] -> Vinyl Collection Card
      */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 sm:gap-6">
        {/* [span 2] Recently Played Tracks */}
        <div className="col-span-1 lg:col-span-2">
          <RecentlyPlayedCompactGrid
            tracks={recentlyPlayedTracks}
            isLoading={isRecentLoading}
            currentTrackId={currentTrack?.id}
            isPlaying={isPlaying}
            onPlayTrack={handlePlayTrack}
            onAddToQueue={handleAddToQueue}
            onPlayAll={handlePlayAllRecent}
            maxItems={8}
          />
        </div>

        {/* [span 1] My Playlists Placeholder */}
        <div className="col-span-1">
          <HomePlaylistsPlaceholder className="h-full" />
        </div>

        {/* [span 1] Interactive Vinyl Collection Card */}
        <div className="col-span-1">
          <VinylCollectionCard
            className="h-full"
            trackCount={tracks.length}
            storageBytes={user?.storageUsedBytes || 0}
            recentArtworks={recentArtworks}
            onNavigateLibrary={onNavigateLibrary}
          />
        </div>
      </div>
    </div>
  );
};
