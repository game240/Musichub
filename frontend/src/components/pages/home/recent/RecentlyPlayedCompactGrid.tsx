import React, { useState } from 'react';
import { History, Play, Pause, ListPlus, ChevronDown } from 'lucide-react';
import type { MusicFileDto } from '../../../../types/music';
import { TrackArtwork } from '../../../molecules/TrackArtwork';
import { formatRelativeTime } from '../../../../utils/formatTime';
import { Skeleton } from '../../../atoms/Skeleton';
import { cn } from '../../../../utils/cn';

export interface RecentlyPlayedCompactGridProps {
  tracks: MusicFileDto[];
  isLoading?: boolean;
  currentTrackId?: number;
  isPlaying: boolean;
  onPlayTrack: (track: MusicFileDto, playlist?: MusicFileDto[]) => void;
  onAddToQueue: (track: MusicFileDto) => void;
  onPlayAll?: () => void;
  maxItems?: number;
}

export const RecentlyPlayedCompactGrid: React.FC<RecentlyPlayedCompactGridProps> = ({
  tracks,
  isLoading = false,
  currentTrackId,
  isPlaying,
  onPlayTrack,
  onAddToQueue,
  onPlayAll,
  maxItems = 8,
}) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const displayTracks = tracks.slice(0, maxItems);

  return (
    <section
      aria-label="최근 들은 곡 빠른 재생"
      className="flex flex-col gap-3 rounded-2xl bg-[#0f1012] border border-white/[0.08] p-4 sm:p-5 backdrop-blur-md"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <div className="p-1 rounded-md bg-[#5e6ad2]/15 text-[#5e6ad2] border border-[#5e6ad2]/30 shrink-0">
            <History className="w-4 h-4" />
          </div>
          <div className="flex items-center gap-2">
            <h2 className="text-sm sm:text-base font-bold text-neutral-100 truncate">
              최근 들은 곡
            </h2>
          </div>
        </div>

        {/* Play all action */}
        {!isLoading && displayTracks.length > 0 && onPlayAll && (
          <button
            type="button"
            onClick={onPlayAll}
            className="flex items-center gap-1.5 text-xs text-neutral-300 hover:text-white px-2.5 py-1 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.06] transition-colors cursor-pointer"
          >
            <Play className="w-3 h-3 fill-current" />
            <span className="font-medium">모두 재생</span>
          </button>
        )}
      </div>

      {/* Grid Content with Mobile Fade Cover */}
      <div className="relative">
        {isLoading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            {Array.from({ length: 8 }).map((_, i) => (
              <div
                key={i}
                className={cn(
                  'items-center gap-3 p-2 rounded-xl bg-white/[0.02] border border-white/[0.04]',
                  i >= 4 ? 'hidden sm:flex' : 'flex',
                )}
              >
                <Skeleton className="w-11 h-11 rounded-lg shrink-0 bg-white/[0.08]" />
                <div className="flex-1 space-y-1.5 min-w-0">
                  <Skeleton className="h-3.5 w-3/4 rounded bg-white/[0.08]" />
                  <Skeleton className="h-2.5 w-1/2 rounded bg-white/[0.06]" />
                </div>
              </div>
            ))}
          </div>
        ) : displayTracks.length === 0 ? (
          <div className="py-8 text-center text-xs text-neutral-400">
            <p>아직 최근 재생 기록이 없습니다.</p>
            <p className="text-[11px] text-neutral-400 mt-1">
              보관함에서 곡을 재생하면 여기에 자동으로 표시됩니다.
            </p>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
              {displayTracks.map((track, idx) => {
                const isCurrent = track.id === currentTrackId;
                const isCurrentPlaying = isCurrent && isPlaying;
                const isHiddenOnMobile = !isExpanded && idx >= 4;

                return (
                  <div
                    key={track.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => onPlayTrack(track, displayTracks)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onPlayTrack(track, displayTracks);
                      }
                    }}
                    className={cn(
                      'group/item relative items-center justify-between p-2 rounded-xl border transition-all cursor-pointer select-none',
                      isHiddenOnMobile ? 'hidden sm:flex' : 'flex',
                      isCurrent
                        ? 'bg-[#5e6ad2]/15 border-[#5e6ad2]/40 shadow-sm'
                        : 'bg-white/[0.02] hover:bg-white/[0.06] border-white/[0.04] hover:border-white/[0.1]',
                    )}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      {/* Artwork with overlay play indicator */}
                      <div className="relative w-11 h-11 rounded-lg overflow-hidden shrink-0 border border-white/[0.06] bg-black/40">
                        <TrackArtwork
                          hasArtwork={track.hasArtwork}
                          artworkUrl={track.artworkUrl}
                          trackId={track.id}
                          title={track.title}
                          size="sm"
                          className="w-full h-full object-cover"
                        />

                        {/* Dark overlay on hover or active */}
                        <div
                          className={cn(
                            'absolute inset-0 bg-black/45 flex items-center justify-center transition-opacity',
                            isCurrentPlaying
                              ? 'opacity-100'
                              : 'opacity-0 group-hover/item:opacity-100',
                          )}
                        >
                          {isCurrentPlaying ? (
                            <Pause className="w-4 h-4 text-white fill-current" />
                          ) : (
                            <Play className="w-4 h-4 text-white fill-current ml-0.5" />
                          )}
                        </div>
                      </div>

                      {/* Title & Artist & Time */}
                      <div className="min-w-0 flex-1">
                        <div
                          className={cn(
                            'text-xs font-semibold truncate',
                            isCurrent
                              ? 'text-[#828cf8]'
                              : 'text-neutral-200 group-hover/item:text-white',
                          )}
                          title={track.title || track.fileName}
                        >
                          {track.title || track.fileName}
                        </div>
                        <div
                          className="text-[11px] text-neutral-400 truncate"
                          title={track.artist || '알 수 없는 아티스트'}
                        >
                          {track.artist || '알 수 없는 아티스트'}
                        </div>
                        {track.lastPlayedAt && (
                          <div className="text-[10px] text-neutral-400 mt-0.5 truncate">
                            {formatRelativeTime(track.lastPlayedAt)}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Quick Add to Queue Button */}
                    <div className="shrink-0 ml-1.5 opacity-0 group-hover/item:opacity-100 transition-opacity">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onAddToQueue(track);
                        }}
                        className="p-1.5 text-neutral-400 hover:text-white rounded-lg hover:bg-white/[0.1] transition-colors cursor-pointer"
                        aria-label="대기열에 추가"
                      >
                        <ListPlus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Mobile Blur & Fade Gradient Cover when Collapsed */}
            {!isExpanded && displayTracks.length > 4 && (
              <div
                onClick={() => setIsExpanded(true)}
                className="sm:hidden absolute -bottom-1 -left-1 -right-1 h-20 bg-gradient-to-t from-[#0f1012] via-[#0f1012]/85 to-transparent flex items-end justify-center pb-2 cursor-pointer backdrop-blur-[1.5px] rounded-b-2xl group"
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsExpanded(true);
                  }}
                  className="flex items-center gap-1 py-1 px-3 text-xs font-semibold text-neutral-300 group-hover:text-white transition-colors cursor-pointer"
                >
                  <span>더보기</span>
                  <ChevronDown className="w-3.5 h-3.5 text-neutral-400 group-hover:text-white transition-transform group-hover:translate-y-0.5" />
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {/* Mobile-only Collapse Button when Expanded */}
      {isExpanded && displayTracks.length > 4 && (
        <div className="sm:hidden pt-2 border-t border-white/[0.04] flex justify-center">
          <button
            type="button"
            onClick={() => setIsExpanded(false)}
            className="flex items-center gap-1 py-1 px-3 text-xs font-semibold text-neutral-400 hover:text-white transition-colors cursor-pointer"
          >
            <span>접기</span>
            <ChevronDown className="w-3.5 h-3.5 rotate-180 text-neutral-400" />
          </button>
        </div>
      )}
    </section>
  );
};
