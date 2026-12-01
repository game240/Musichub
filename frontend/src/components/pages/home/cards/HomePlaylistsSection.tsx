import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ListMusic, Play, Plus, ChevronLeft, ChevronRight } from 'lucide-react';
import { playlistApi } from '../../../../api/playlistApi';
import type { PlaylistSummaryDto } from '../../../../types/playlist';
import { usePlayerStore } from '../../../../stores/playerStore';
import { toast } from '../../../../stores/toastStore';
import { Tooltip } from '../../../atoms/Tooltip';
import { Skeleton } from '../../../atoms/Skeleton';
import { Button } from '../../../atoms/Button';
import { PlaylistCoverArt } from '../../playlists/PlaylistCoverArt';
import { PlaylistFormModal } from '../../playlists/PlaylistFormModal';
import { cn } from '../../../../utils/cn';

export interface HomePlaylistsSectionProps {
  className?: string;
  onNavigatePlaylist: (playlistId: number) => void;
}

export const HomePlaylistsSection: React.FC<HomePlaylistsSectionProps> = ({
  className = '',
  onNavigatePlaylist,
}) => {
  const queryClient = useQueryClient();
  const { playTrack } = usePlayerStore();
  const carouselRef = useRef<HTMLDivElement>(null);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [playingPlaylistId, setPlayingPlaylistId] = useState<number | null>(null);
  const [scrollMeta, setScrollMeta] = useState({
    canPrev: false,
    canNext: false,
  });

  const { data: playlists = [], isLoading } = useQuery({
    queryKey: ['playlists'],
    queryFn: playlistApi.listPlaylists,
  });

  const createMutation = useMutation({
    mutationFn: (values: { name: string; description: string | null }) =>
      playlistApi.createPlaylist(values),
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ['playlists'] });
      toast.success(`'${created.name}' 플레이리스트를 만들었습니다.`);
      setIsCreateModalOpen(false);
    },
    onError: () => {
      toast.error('플레이리스트를 만들지 못했습니다.');
    },
  });

  const updateScrollMeta = useCallback(() => {
    const el = carouselRef.current;
    if (!el) return;

    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    const canPrev = el.scrollLeft > 4;
    const canNext = maxScroll > 4 && el.scrollLeft < maxScroll - 4;

    setScrollMeta((prev) =>
      prev.canPrev === canPrev && prev.canNext === canNext ? prev : { canPrev, canNext },
    );
  }, []);

  useEffect(() => {
    const el = carouselRef.current;
    if (!el) return;

    updateScrollMeta();

    const observer = new ResizeObserver(updateScrollMeta);
    observer.observe(el);
    return () => observer.disconnect();
  }, [updateScrollMeta, playlists.length]);

  const handleScrollBy = (direction: 'prev' | 'next') => {
    const el = carouselRef.current;
    if (!el) return;
    const step = Math.max(180, Math.round(el.clientWidth * 0.7));
    el.scrollBy({
      left: direction === 'prev' ? -step : step,
      behavior: 'smooth',
    });
  };

  const handleQuickPlay = async (e: React.MouseEvent, playlist: PlaylistSummaryDto) => {
    e.stopPropagation();
    if (playingPlaylistId === playlist.id) return;
    if (playlist.trackCount === 0) {
      toast.info(`'${playlist.name}' 플레이리스트가 비어 있습니다.`);
      return;
    }

    try {
      setPlayingPlaylistId(playlist.id);
      const detail = await queryClient.ensureQueryData({
        queryKey: ['playlist', playlist.id],
        queryFn: () => playlistApi.getPlaylistDetail(playlist.id),
      });
      const tracks = detail.items.map((item) => item.track);
      if (tracks.length === 0) {
        toast.info(`'${playlist.name}'에 재생 가능한 곡이 없습니다.`);
        return;
      }
      await playTrack(tracks[0], {
        playlist: tracks,
        playlistItemIds: detail.items.map((item) => item.itemId),
        context: { type: 'playlist', playlistId: playlist.id },
        targetIndex: 0,
      });
    } catch {
      toast.error('플레이리스트를 재생하지 못했습니다.');
    } finally {
      setPlayingPlaylistId(null);
    }
  };

  return (
    <>
      <div
        className={cn(
          'rounded-2xl bg-[#0f1012] border border-white/[0.08] p-5 sm:p-6 flex flex-col justify-between',
          'min-h-[220px] sm:min-h-[250px]',
          className,
        )}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 mb-3">
          <div className="flex items-center gap-2 min-w-0">
            <div className="p-1 rounded-lg bg-[#5e6ad2]/15 border border-[#5e6ad2]/30 text-[#5e6ad2] shrink-0">
              <ListMusic className="w-4 h-4" />
            </div>
            <h2 className="text-sm sm:text-base font-bold text-neutral-100 truncate">
              내 플레이리스트
            </h2>
            {!isLoading && playlists.length > 0 && (
              <span className="text-xs text-neutral-400 font-medium">{playlists.length}</span>
            )}
          </div>

          <Tooltip content="새 플레이리스트 만들기" side="top">
            <button
              type="button"
              onClick={() => setIsCreateModalOpen(true)}
              className="p-1.5 rounded-lg border border-white/[0.08] bg-white/[0.04] text-neutral-400 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer shrink-0"
              aria-label="새 플레이리스트 만들기"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </Tooltip>
        </div>

        {/* Body */}
        {isLoading ? (
          <div className="flex-1 flex items-center gap-2.5 overflow-hidden my-1">
            {Array.from({ length: 3 }).map((_, idx) => (
              <div
                key={idx}
                className="w-[114px] sm:w-[132px] shrink-0 rounded-xl border border-white/[0.04] bg-white/[0.02] p-2.5 space-y-2"
              >
                <Skeleton className="w-full aspect-square rounded-lg" />
                <Skeleton className="h-3.5 w-4/5 rounded" />
                <Skeleton className="h-3 w-1/2 rounded" />
              </div>
            ))}
          </div>
        ) : playlists.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center py-4 gap-3">
            <div className="w-11 h-11 rounded-2xl bg-[#5e6ad2]/10 border border-[#5e6ad2]/25 text-[#8590ea] flex items-center justify-center">
              <ListMusic className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-medium text-neutral-200">
                나만의 플레이리스트를 만들어 보세요
              </p>
              <p className="text-xs text-neutral-400">
                원하는 분위기와 순서로 곡을 모아 바로 재생할 수 있습니다.
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => setIsCreateModalOpen(true)}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>첫 플레이리스트 만들기</span>
            </Button>
          </div>
        ) : (
          <div className="relative flex-1 flex items-center my-1">
            <div
              ref={carouselRef}
              onScroll={updateScrollMeta}
              className="flex gap-2.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden snap-x items-stretch w-full"
            >
              {playlists.map((playlist) => (
                <div
                  key={playlist.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => onNavigatePlaylist(playlist.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onNavigatePlaylist(playlist.id);
                    }
                  }}
                  className="w-[114px] sm:w-[132px] shrink-0 snap-start rounded-xl border border-white/[0.04] hover:border-white/[0.12] bg-white/[0.02] hover:bg-white/[0.06] p-2.5 flex flex-col justify-between text-left cursor-pointer group transition-all select-none"
                >
                  {/* Cover Artwork + Hover Play Button */}
                  <div className="relative mb-2">
                    <PlaylistCoverArt
                      seed={playlist.id}
                      artworkUrls={playlist.coverArtworkUrls}
                      alt={playlist.name}
                      size="md"
                    />
                    <button
                      type="button"
                      onClick={(e) => handleQuickPlay(e, playlist)}
                      aria-label={`${playlist.name} 재생`}
                      className="absolute inset-0 bg-black/45 rounded-lg flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                    >
                      <div className="w-8 h-8 rounded-full bg-[#5e6ad2] hover:bg-[#6f7cf4] text-white flex items-center justify-center shadow-lg transition-transform hover:scale-105">
                        <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                      </div>
                    </button>
                  </div>

                  {/* Title & Count */}
                  <div className="w-full min-w-0">
                    <div className="text-xs font-semibold text-neutral-200 group-hover:text-white truncate">
                      {playlist.name}
                    </div>
                    <div className="text-[11px] text-neutral-400 truncate mt-0.5">
                      {playlist.trackCount}곡
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {scrollMeta.canNext && (
              <div className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-[#0f1012] to-transparent" />
            )}
          </div>
        )}

        {/* Bottom Footer: Step Controls */}
        <div className="pt-2 border-t border-white/[0.04] flex items-center justify-end gap-1">
          <button
            type="button"
            onClick={() => handleScrollBy('prev')}
            disabled={!scrollMeta.canPrev}
            aria-label="이전 플레이리스트 보기"
            className={cn(
              'p-1 rounded-md border border-white/[0.08] transition-colors',
              scrollMeta.canPrev
                ? 'bg-white/[0.04] text-neutral-300 hover:text-white hover:bg-white/[0.08] cursor-pointer'
                : 'bg-transparent text-neutral-600 border-white/[0.04] cursor-default',
            )}
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => handleScrollBy('next')}
            disabled={!scrollMeta.canNext}
            aria-label="다음 플레이리스트 보기"
            className={cn(
              'p-1 rounded-md border border-white/[0.08] transition-colors',
              scrollMeta.canNext
                ? 'bg-white/[0.04] text-neutral-300 hover:text-white hover:bg-white/[0.08] cursor-pointer'
                : 'bg-transparent text-neutral-600 border-white/[0.04] cursor-default',
            )}
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <PlaylistFormModal
        isOpen={isCreateModalOpen}
        onClose={() => setIsCreateModalOpen(false)}
        mode="create"
        isSubmitting={createMutation.isPending}
        onSubmit={async (values) => {
          await createMutation.mutateAsync(values);
        }}
      />
    </>
  );
};
