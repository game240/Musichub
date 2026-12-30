import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChevronDown,
  ListMusic,
  MoreHorizontal,
  Pencil,
  RotateCcw,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { musicApi } from '../../../../api/musicApi';
import type { MusicFileDto } from '../../../../types/music';
import { Badge } from '../../../atoms/Badge';
import { Button } from '../../../atoms/Button';
import { Spinner } from '../../../atoms/Spinner';
import { Tooltip } from '../../../atoms/Tooltip';
import { TrackArtwork } from '../../../molecules/TrackArtwork';
import { EditMetadataModal } from '../../../organisms/EditMetadataModal';
import { LyricsAutoFetchButton } from '../../../organisms/LyricsAutoFetchButton';
import { LyricsAutoFetchModal } from '../../../organisms/LyricsAutoFetchModal';
import { useTagSyncStore } from '../../../../stores/tagSyncStore';
import { toast } from '../../../../stores/toastStore';
import { cn } from '../../../../utils/cn';
import { getLrcOffsetMs, parseLyrics, setLrcOffsetMs } from './lrcParser';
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
  const [isAutoFetchModalOpen, setIsAutoFetchModalOpen] = useState(false);
  const [syncBarTrackId, setSyncBarTrackId] = useState<number | null>(null);
  const [draftOffset, setDraftOffset] = useState<{ trackId: number; offsetMs: number } | null>(
    null,
  );
  const [isSavingOffset, setIsSavingOffset] = useState(false);
  const [isMobileFabOpen, setIsMobileFabOpen] = useState(false);
  const [mobileSyncBarOffsetPx, setMobileSyncBarOffsetPx] = useState(0);
  const mobileFabRef = useRef<HTMLDivElement>(null);
  const mobileSyncBarRef = useRef<HTMLDivElement>(null);
  const activeLyricsModalJobId = useTagSyncStore((state) => state.activeLyricsModalJobId);

  const handleCloseOverlay = () => {
    setIsMobileFabOpen(false);
    onClose();
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !isOpen) {
        return;
      }
      if (isMobileFabOpen) {
        setIsMobileFabOpen(false);
        return;
      }
      if (!isEditModalOpen && !isAutoFetchModalOpen && !activeLyricsModalJobId) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [
    isOpen,
    isMobileFabOpen,
    isEditModalOpen,
    isAutoFetchModalOpen,
    activeLyricsModalJobId,
    onClose,
  ]);

  useEffect(() => {
    if (!isMobileFabOpen) {
      return;
    }
    const handlePointerDown = (e: PointerEvent) => {
      if (mobileFabRef.current && !mobileFabRef.current.contains(e.target as Node)) {
        setIsMobileFabOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [isMobileFabOpen]);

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
  const isSyncBarOpen = syncBarTrackId === resolvedTrack.id;
  const baseOffsetMs = useMemo(() => getLrcOffsetMs(rawLyrics), [rawLyrics]);
  const draftOffsetMs =
    draftOffset && draftOffset.trackId === resolvedTrack.id ? draftOffset.offsetMs : null;
  const effectiveOffsetMs = draftOffsetMs ?? baseOffsetMs;
  const previewRawLyrics = useMemo(() => {
    if (!rawLyrics || draftOffsetMs === null) {
      return rawLyrics;
    }
    return setLrcOffsetMs(rawLyrics, draftOffsetMs);
  }, [rawLyrics, draftOffsetMs]);
  const parsedLyrics = useMemo(() => parseLyrics(previewRawLyrics), [previewRawLyrics]);
  const hasUnsavedOffset = draftOffsetMs !== null && draftOffsetMs !== baseOffsetMs;

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    void useTagSyncStore
      .getState()
      .recoverActiveLyricsJob(resolvedTrack.id, resolvedTrack.title || resolvedTrack.fileName);
  }, [isOpen, resolvedTrack.id, resolvedTrack.title, resolvedTrack.fileName]);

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
    setDraftOffset(null);
    onTrackUpdated(updated);
  };

  const handleAdjustOffset = (deltaMs: number) => {
    setDraftOffset((prev) => {
      const current = prev && prev.trackId === resolvedTrack.id ? prev.offsetMs : baseOffsetMs;
      return { trackId: resolvedTrack.id, offsetMs: current + deltaMs };
    });
  };

  const handleSaveOffset = async () => {
    if (!rawLyrics || draftOffsetMs === null || isSavingOffset) {
      return;
    }
    setIsSavingOffset(true);
    try {
      const updatedLyrics = setLrcOffsetMs(rawLyrics, draftOffsetMs);
      const updated = await musicApi.updateMetadata(resolvedTrack.id, {
        title: resolvedTrack.title ?? undefined,
        artist: resolvedTrack.artist ?? undefined,
        album: resolvedTrack.album ?? undefined,
        year: resolvedTrack.year ?? undefined,
        genre: resolvedTrack.genre ?? undefined,
        trackNumber: resolvedTrack.trackNumber ?? undefined,
        lyrics: updatedLyrics,
      });
      useTagSyncStore.getState().startSync(updated.id, updated.title || updated.fileName);
      handleEditSuccess(updated);
      setSyncBarTrackId(null);
      toast.success('가사 싱크 오프셋을 저장했습니다.');
    } catch {
      toast.error('싱크 저장에 실패했습니다.');
    } finally {
      setIsSavingOffset(false);
    }
  };

  const isSyncBarVisible = isSyncBarOpen && parsedLyrics.mode === 'synced';
  const effectiveMobileTopInsetPx = isSyncBarVisible ? mobileSyncBarOffsetPx : 0;
  const mobileLyricsTask = useTagSyncStore((state) =>
    state.tasks.find((t) => t.kind === 'lyrics-ai' && t.trackId === resolvedTrack.id),
  );
  const mobileTaskDotClass =
    mobileLyricsTask?.status === 'syncing'
      ? 'bg-[#8590ea] animate-pulse'
      : mobileLyricsTask?.status === 'completed' && !mobileLyricsTask.autoApplied
        ? 'bg-emerald-400'
        : null;

  useEffect(() => {
    if (!isOpen || !isSyncBarVisible) {
      return;
    }
    const barEl = mobileSyncBarRef.current;
    if (!barEl) {
      return;
    }
    const updateOffset = () => {
      const height = barEl.getBoundingClientRect().height;
      setMobileSyncBarOffsetPx(height > 0 ? Math.ceil(height + 48) : 0);
    };
    updateOffset();
    if (typeof ResizeObserver === 'undefined') {
      return;
    }
    const observer = new ResizeObserver(updateOffset);
    observer.observe(barEl);
    return () => {
      observer.disconnect();
    };
  }, [isOpen, isSyncBarVisible, hasUnsavedOffset, effectiveOffsetMs]);

  const SYNC_ADJUST_STEPS_MS = [-500, -100, 100, 500] as const;

  const renderSyncControlBar = (
    wrapperClassName?: string,
    ref?: React.Ref<HTMLDivElement>,
    compactLabel = false,
  ) => {
    if (!isSyncBarVisible) {
      return null;
    }
    return (
      <div
        ref={ref}
        className={cn(
          'flex flex-wrap items-center justify-between gap-1.5 sm:gap-2 rounded-xl border border-white/8 bg-white/4 px-2.5 sm:px-3 py-1.5 sm:py-2 backdrop-blur-md shrink-0',
          wrapperClassName,
        )}
      >
        <div className="flex items-center gap-1.5 sm:gap-2 text-xs text-neutral-300">
          <span className="font-medium">{compactLabel ? '싱크' : '싱크 조절'}</span>
          <span className="font-mono tabular-nums text-[#a5aef3]">
            {effectiveOffsetMs > 0
              ? `+${(effectiveOffsetMs / 1000).toFixed(1)}s`
              : `${(effectiveOffsetMs / 1000).toFixed(1)}s`}
          </span>
        </div>
        <div className="flex items-center gap-0.5 sm:gap-1">
          {SYNC_ADJUST_STEPS_MS.map((deltaMs) => (
            <Button
              key={deltaMs}
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => handleAdjustOffset(deltaMs)}
              disabled={isSavingOffset}
              className="px-1.5 sm:px-2 py-1 text-[11px] font-mono"
            >
              {deltaMs > 0 ? `+${deltaMs / 1000}s` : `${deltaMs / 1000}s`}
            </Button>
          ))}
          {effectiveOffsetMs !== 0 && (
            <button
              type="button"
              onClick={() => setDraftOffset({ trackId: resolvedTrack.id, offsetMs: 0 })}
              disabled={isSavingOffset}
              title="오프셋 초기화"
              className="p-1 text-neutral-400 hover:text-white rounded-md hover:bg-white/8 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
          {hasUnsavedOffset && (
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={handleSaveOffset}
              disabled={isSavingOffset}
              className="ml-0.5 sm:ml-1 px-2 sm:px-2.5 py-1 text-[11px]"
            >
              {isSavingOffset ? <Spinner size="sm" /> : '저장'}
            </Button>
          )}
        </div>
      </div>
    );
  };

  const overlayContent = (
    <>
      {/* Backdrop overlay */}
      <div
        className={cn(
          'fixed inset-0 z-40 bg-black/60 backdrop-blur-xs transition-opacity duration-300',
          isOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none',
        )}
        onClick={handleCloseOverlay}
        aria-hidden="true"
      />

      {/* Full-height Now Playing & Lyrics Overlay extending behind bottom player dock */}
      <aside
        aria-label="지금 재생 중 및 가사"
        aria-hidden={!isOpen}
        className={cn(
          'fixed inset-0 z-40 safe-area-top bg-[#08090a] pb-16 md:pb-20 flex flex-col overflow-hidden transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]',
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
          className="pointer-events-none absolute inset-0 bg-linear-to-b from-[#08090a]/75 via-[#08090a]/90 to-[#08090a]"
        />

        {/* Top-Center Subtle Close Control */}
        <div className="absolute safe-area-overlay-control md:top-3.5 left-1/2 -translate-x-1/2 z-20">
          <Tooltip content="닫기" side="bottom">
            <button
              type="button"
              onClick={handleCloseOverlay}
              aria-label="가사 화면 닫기"
              className="flex items-center justify-center w-11 h-7 rounded-full text-neutral-400/55 hover:text-neutral-100 hover:bg-white/6 transition-all cursor-pointer"
            >
              <ChevronDown className="w-5 h-5" />
            </button>
          </Tooltip>
        </div>

        {/* Desktop Top-Right Floating Queue Button */}
        <div className="hidden md:flex items-center absolute top-4 right-6 z-20 p-1 rounded-xl border border-white/8 bg-[#0f1011]/80 backdrop-blur-md shadow-lg">
          <Tooltip content="재생목록으로 전환" side="bottom">
            <button
              type="button"
              onClick={() => {
                setIsMobileFabOpen(false);
                onOpenQueue();
              }}
              aria-label="재생목록 열기"
              className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-neutral-300 hover:text-white rounded-lg hover:bg-white/8 transition-colors cursor-pointer"
            >
              <ListMusic className="w-4 h-4" />
              <span>재생목록</span>
            </button>
          </Tooltip>
        </div>

        {/* Body */}
        <div className="relative z-10 flex-1 min-h-0 w-full max-w-6xl mx-auto px-4 sm:px-8 py-0 flex flex-col md:grid md:grid-cols-12 md:gap-10">
          {/* Desktop Left Track Info Column */}
          <section className="hidden md:flex md:col-span-5 flex-col justify-center items-start gap-5 pr-2 py-8">
            <TrackArtwork
              trackId={resolvedTrack.id}
              hasArtwork={resolvedTrack.hasArtwork}
              artworkUrl={artworkSrc}
              title={resolvedTrack.title}
              size="lg"
              className="w-56 h-56 lg:w-64 lg:h-64 rounded-2xl shadow-2xl border-white/12"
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

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <LyricsAutoFetchButton
                trackId={resolvedTrack.id}
                onOpenFetchModal={() => setIsAutoFetchModalOpen(true)}
                size="sm"
              />

              {parsedLyrics.mode === 'synced' && (
                <Tooltip content="싱크 미세조정" side="bottom">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      setSyncBarTrackId((prev) =>
                        prev === resolvedTrack.id ? null : resolvedTrack.id,
                      )
                    }
                    className={cn(
                      isSyncBarOpen &&
                        'bg-[#5e6ad2]/15 text-[#a5aef3] border-[#5e6ad2]/30 hover:bg-[#5e6ad2]/20',
                    )}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>싱크</span>
                  </Button>
                </Tooltip>
              )}

              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setIsEditModalOpen(true)}
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>{parsedLyrics.mode === 'empty' ? '가사 입력' : '가사 수정'}</span>
              </Button>
            </div>

            {renderSyncControlBar('w-full max-w-sm')}
          </section>

          {/* Lyrics Column */}
          <section className="relative flex-1 md:col-span-7 flex flex-col min-h-0 md:pt-14">
            {renderSyncControlBar(
              'md:hidden absolute top-10 inset-x-0 z-10 bg-[#121316]/90 border-white/10 shadow-xl backdrop-blur-xl',
              mobileSyncBarRef,
              true,
            )}

            <LyricsViewer
              key={resolvedTrack.id}
              trackId={resolvedTrack.id}
              parsedLyrics={parsedLyrics}
              currentTime={currentTime}
              isVisible={isOpen}
              mobileTopInsetPx={effectiveMobileTopInsetPx}
              shiftReturnUp={isMobileFabOpen && parsedLyrics.mode !== 'empty'}
              isLoading={isLoading && rawLyrics == null}
              isError={isError && rawLyrics == null}
              onRetry={() => {
                void refetch();
              }}
              onEditLyrics={() => setIsEditModalOpen(true)}
              onAutoFetchLyrics={() => setIsAutoFetchModalOpen(true)}
              onSeek={onSeek}
            />

            {parsedLyrics.mode !== 'empty' && (
              <div
                ref={mobileFabRef}
                className="md:hidden pointer-events-none absolute bottom-3.5 right-0 z-20 flex justify-end"
              >
                <div
                  className={cn(
                    'pointer-events-auto inline-flex h-9 items-center px-1 rounded-full border bg-[#121316]/95 shadow-2xl backdrop-blur-xl transition-colors duration-300',
                    isMobileFabOpen
                      ? 'border-white/12'
                      : isSyncBarOpen
                        ? 'border-[#5e6ad2]/40'
                        : 'border-white/12 hover:bg-[#1a1c20]',
                  )}
                >
                  <div
                    aria-hidden={!isMobileFabOpen}
                    className={cn(
                      'grid transition-[grid-template-columns,opacity,visibility] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]',
                      isMobileFabOpen
                        ? 'grid-cols-[1fr] opacity-100 visible'
                        : 'grid-cols-[0fr] opacity-0 invisible pointer-events-none',
                    )}
                  >
                    <div className="overflow-hidden min-w-0">
                      <div className="flex items-center gap-0.5 pr-0.5 whitespace-nowrap">
                        <LyricsAutoFetchButton
                          trackId={resolvedTrack.id}
                          onOpenFetchModal={() => {
                            setIsMobileFabOpen(false);
                            setIsAutoFetchModalOpen(true);
                          }}
                          size="sm"
                          className="h-7 rounded-full border-transparent bg-transparent hover:bg-white/8 px-2.5 py-0 whitespace-nowrap"
                        />

                        <span className="h-3.5 w-px bg-white/10 shrink-0" aria-hidden="true" />

                        {parsedLyrics.mode === 'synced' && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                setSyncBarTrackId((prev) =>
                                  prev === resolvedTrack.id ? null : resolvedTrack.id,
                                )
                              }
                              aria-label="싱크 미세조정"
                              aria-pressed={isSyncBarOpen}
                              className={cn(
                                'inline-flex h-7 items-center gap-1 px-2 rounded-full text-xs font-medium transition-colors cursor-pointer whitespace-nowrap',
                                isSyncBarOpen
                                  ? 'bg-[#5e6ad2]/20 text-[#a5aef3]'
                                  : 'text-neutral-200 hover:bg-white/8 hover:text-white',
                              )}
                            >
                              <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                              <span>싱크</span>
                            </button>
                            <span className="h-3.5 w-px bg-white/10 shrink-0" aria-hidden="true" />
                          </>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            setIsMobileFabOpen(false);
                            setIsEditModalOpen(true);
                          }}
                          aria-label="가사 수정"
                          className="inline-flex h-7 items-center gap-1 px-2 rounded-full text-xs font-medium text-neutral-200 hover:bg-white/8 hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <Pencil className="w-3.5 h-3.5 shrink-0" />
                          <span>수정</span>
                        </button>

                        <span className="h-3.5 w-px bg-white/10 shrink-0" aria-hidden="true" />
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setIsMobileFabOpen((prev) => !prev)}
                    aria-label={isMobileFabOpen ? '가사 도구 접기' : '가사 도구 펼치기'}
                    aria-expanded={isMobileFabOpen}
                    className={cn(
                      'relative inline-flex h-7 w-7 items-center justify-center rounded-full transition-colors cursor-pointer shrink-0',
                      isMobileFabOpen
                        ? 'text-neutral-400 hover:text-white hover:bg-white/8'
                        : isSyncBarOpen
                          ? 'text-[#a5aef3]'
                          : 'text-neutral-200 hover:text-white',
                    )}
                  >
                    <MoreHorizontal
                      className={cn(
                        'w-4 h-4 transition-all duration-200',
                        isMobileFabOpen
                          ? 'opacity-0 scale-75 rotate-90'
                          : 'opacity-100 scale-100 rotate-0',
                      )}
                    />
                    <X
                      className={cn(
                        'w-3.5 h-3.5 absolute transition-all duration-200',
                        isMobileFabOpen
                          ? 'opacity-100 scale-100 rotate-0'
                          : 'opacity-0 scale-75 -rotate-90',
                      )}
                    />
                    {mobileTaskDotClass && (
                      <span
                        className={cn(
                          'absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full ring-2 ring-[#08090a] transition-opacity duration-200',
                          mobileTaskDotClass,
                          isMobileFabOpen ? 'opacity-0' : 'opacity-100',
                        )}
                        aria-hidden="true"
                      />
                    )}
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>
      </aside>
    </>
  );

  return (
    <>
      {typeof document !== 'undefined'
        ? createPortal(overlayContent, document.body)
        : overlayContent}

      {/* Inline Metadata / Lyrics Editor Modal */}
      <EditMetadataModal
        isOpen={isEditModalOpen}
        onClose={() => setIsEditModalOpen(false)}
        track={resolvedTrack}
        onSuccess={handleEditSuccess}
      />

      {/* AI Lyrics Auto-Fetch Launch Modal */}
      <LyricsAutoFetchModal
        isOpen={isAutoFetchModalOpen}
        onClose={() => setIsAutoFetchModalOpen(false)}
        track={resolvedTrack}
      />
    </>
  );
};
