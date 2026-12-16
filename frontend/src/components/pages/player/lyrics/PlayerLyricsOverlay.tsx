import React, { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ListMusic, Mic2, Pencil } from 'lucide-react';
import { musicApi } from '../../../../api/musicApi';
import type { MusicFileDto } from '../../../../types/music';
import { Badge } from '../../../atoms/Badge';
import { Button } from '../../../atoms/Button';
import { Tooltip } from '../../../atoms/Tooltip';
import { TrackArtwork } from '../../../molecules/TrackArtwork';
import { EditMetadataModal } from '../../../organisms/EditMetadataModal';
import { cn } from '../../../../utils/cn';
import { parseLyrics } from './lrcParser';
import { LyricsViewer } from './LyricsViewer';

export interface PlayerLyricsOverlayProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenQueue: () => void;
  track: MusicFileDto;
  currentTime: number;
  onSeek: (timeSec: number) => void;
  onTrackUpdated: (updatedTrack: MusicFileDto) => void;
}

export const PlayerLyricsOverlay: React.FC<PlayerLyricsOverlayProps> = ({
  isOpen,
  onClose,
  onOpenQueue,
  track,
  currentTime,
  onSeek,
  onTrackUpdated,
}) => {
  const queryClient = useQueryClient();
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen && !isEditModalOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, isEditModalOpen, onClose]);

  const {
    data: detailTrack,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ['music-file', track.id],
    queryFn: () => musicApi.getMusicFile(track.id),
    enabled: isOpen,
    staleTime: 60 * 1000,
  });

  const resolvedTrack = detailTrack ?? track;
  const rawLyrics = detailTrack?.lyrics ?? track.lyrics ?? null;
  const parsedLyrics = useMemo(() => parseLyrics(rawLyrics), [rawLyrics]);

  const artworkSrc = resolvedTrack.artworkUrl ?? track.artworkUrl ?? null;
  const hasMetadataChips = Boolean(
    resolvedTrack.album || resolvedTrack.year || resolvedTrack.genre,
  );

  const handleEditSuccess = (updated: MusicFileDto) => {
    queryClient.setQueryData(['music-file', updated.id], updated);
    queryClient.invalidateQueries({ queryKey: ['music-files'] });
    queryClient.invalidateQueries({ queryKey: ['recently-played'] });
    queryClient.invalidateQueries({ queryKey: ['playlists'] });
    queryClient.invalidateQueries({ queryKey: ['playlist'] });
    onTrackUpdated(updated);
  };

  return (
    <>
      {/* Backdrop overlay */}
      <div
        className={cn(
          'fixed inset-0 top-0 bottom-16 md:bottom-20 z-40 bg-black/60 backdrop-blur-xs transition-opacity duration-300',
          isOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none',
        )}
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Full-height Now Playing & Lyrics Overlay above bottom player */}
      <aside
        aria-label="지금 재생 중 및 가사"
        aria-hidden={!isOpen}
        className={cn(
          'fixed inset-x-0 top-0 bottom-16 md:bottom-20 z-40 bg-[#08090a] border-t border-white/[0.08] flex flex-col overflow-hidden transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]',
          isOpen
            ? 'translate-y-0 opacity-100 pointer-events-auto'
            : 'translate-y-6 opacity-0 pointer-events-none',
        )}
      >
        {/* Subtle blurred artwork ambiance */}
        {artworkSrc && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-20 blur-3xl scale-110 bg-cover bg-center"
            style={{ backgroundImage: `url(${artworkSrc})` }}
          />
        )}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#08090a]/75 via-[#08090a]/90 to-[#08090a]"
        />

        {/* Top Bar */}
        <header className="relative z-10 flex items-center justify-between px-4 sm:px-8 py-3.5 border-b border-white/[0.08] bg-[#08090a]/50 backdrop-blur-md shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-1.5 rounded-lg bg-[#5e6ad2]/15 border border-[#5e6ad2]/30 text-[#8590ea] shrink-0">
              <Mic2 className="w-4 h-4" />
            </div>
            <span className="text-xs font-semibold uppercase tracking-wider text-neutral-300 truncate">
              가사 · 곡 정보
            </span>
            {parsedLyrics.mode === 'synced' && (
              <Badge variant="info" className="shrink-0">
                LRC 싱크
              </Badge>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setIsEditModalOpen(true)}
            >
              <Pencil className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">
                {parsedLyrics.mode === 'empty' ? '가사 입력' : '가사 수정'}
              </span>
            </Button>

            <Tooltip content="재생목록으로 전환" side="bottom">
              <Button type="button" variant="ghost" size="sm" onClick={onOpenQueue}>
                <ListMusic className="w-4 h-4" />
                <span className="hidden sm:inline">재생목록</span>
              </Button>
            </Tooltip>

            <Tooltip content="닫기 (Esc)" side="bottom">
              <button
                type="button"
                onClick={onClose}
                aria-label="가사 화면 닫기"
                className="p-1.5 text-neutral-400 hover:text-white rounded-lg hover:bg-white/[0.08] transition-colors cursor-pointer"
              >
                <ChevronDown className="w-5 h-5" />
              </button>
            </Tooltip>
          </div>
        </header>

        {/* Body */}
        <div className="relative z-10 flex-1 min-h-0 w-full max-w-6xl mx-auto px-4 sm:px-8 py-4 sm:py-8 flex flex-col md:grid md:grid-cols-12 md:gap-10">
          {/* Mobile Compact Track Info */}
          <div className="flex md:hidden items-center gap-3 pb-4 mb-2 border-b border-white/[0.08] shrink-0">
            <TrackArtwork
              trackId={resolvedTrack.id}
              hasArtwork={resolvedTrack.hasArtwork}
              artworkUrl={artworkSrc ?? undefined}
              title={resolvedTrack.title}
              size="md"
              className="w-12 h-12 rounded-xl"
            />
            <div className="min-w-0 flex-1">
              <h2 className="text-sm font-semibold text-neutral-100 truncate">
                {resolvedTrack.title || resolvedTrack.fileName}
              </h2>
              <p className="text-xs text-neutral-400 truncate">
                {resolvedTrack.artist || '알 수 없는 아티스트'}
                {resolvedTrack.album ? ` · ${resolvedTrack.album}` : ''}
              </p>
            </div>
          </div>

          {/* Desktop Left Track Info Column */}
          <section className="hidden md:flex md:col-span-5 flex-col justify-center items-start gap-5 pr-2">
            <TrackArtwork
              trackId={resolvedTrack.id}
              hasArtwork={resolvedTrack.hasArtwork}
              artworkUrl={artworkSrc ?? undefined}
              title={resolvedTrack.title}
              size="lg"
              className="w-56 h-56 lg:w-64 lg:h-64 rounded-2xl shadow-2xl border-white/[0.12]"
            />

            <div className="w-full space-y-1.5">
              <h2 className="text-2xl font-bold text-neutral-50 tracking-tight leading-snug line-clamp-2">
                {resolvedTrack.title || resolvedTrack.fileName}
              </h2>
              <p className="text-base text-neutral-300 font-medium truncate">
                {resolvedTrack.artist || '알 수 없는 아티스트'}
              </p>
            </div>

            {hasMetadataChips && (
              <div className="flex flex-wrap items-center gap-2">
                {resolvedTrack.album && <Badge variant="default">{resolvedTrack.album}</Badge>}
                {resolvedTrack.year && <Badge variant="default">{resolvedTrack.year}</Badge>}
                {resolvedTrack.genre && <Badge variant="default">{resolvedTrack.genre}</Badge>}
              </div>
            )}
          </section>

          {/* Lyrics Column */}
          <section className="flex-1 md:col-span-7 flex flex-col min-h-0">
            <LyricsViewer
              key={resolvedTrack.id}
              parsedLyrics={parsedLyrics}
              currentTime={currentTime}
              isLoading={isLoading && rawLyrics == null}
              isError={isError && rawLyrics == null}
              onRetry={() => {
                void refetch();
              }}
              onEditLyrics={() => setIsEditModalOpen(true)}
              onSeek={onSeek}
            />
          </section>
        </div>
      </aside>

      {/* Inline Metadata / Lyrics Editor Modal */}
      <EditMetadataModal
        isOpen={isEditModalOpen}
        onClose={() => setIsEditModalOpen(false)}
        track={resolvedTrack}
        onSuccess={handleEditSuccess}
      />
    </>
  );
};
