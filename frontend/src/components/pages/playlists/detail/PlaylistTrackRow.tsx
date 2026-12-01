import React from 'react';
import { GripVertical, ListPlus, Pause, Play, Trash2 } from 'lucide-react';
import type { PlaylistItemDto } from '../../../../types/playlist';
import type { DropTarget } from '../../../../utils/useVerticalDragAndDrop';
import { TrackArtwork } from '../../../molecules/TrackArtwork';
import { Tooltip } from '../../../atoms/Tooltip';
import { formatDurationMs } from '../../../../utils/formatTime';
import { cn } from '../../../../utils/cn';

export interface PlaylistTrackRowProps {
  item: PlaylistItemDto;
  index: number;
  isCurrent: boolean;
  isPlaying: boolean;
  isDragging: boolean;
  dropTarget: DropTarget | null;
  registerRef: (el: HTMLDivElement | null) => void;
  onPlay: (item: PlaylistItemDto, index: number) => void;
  onAddToQueue: (item: PlaylistItemDto) => void;
  onRemove: (item: PlaylistItemDto) => void;
  onDragStart: (e: React.DragEvent, index: number) => void;
  onDragOver: (e: React.DragEvent, index: number) => void;
  onDrop: (e: React.DragEvent, index: number) => void;
  onDragEnd: () => void;
  onTouchStart: (e: React.TouchEvent, index: number) => void;
  onTouchMove: (e: React.TouchEvent) => void;
  onTouchEnd: () => void;
}

export const PlaylistTrackRow: React.FC<PlaylistTrackRowProps> = ({
  item,
  index,
  isCurrent,
  isPlaying,
  isDragging,
  dropTarget,
  registerRef,
  onPlay,
  onAddToQueue,
  onRemove,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
  onTouchStart,
  onTouchMove,
  onTouchEnd,
}) => {
  const { track } = item;
  const isDropBefore = dropTarget?.index === index && dropTarget?.position === 'before';
  const isDropAfter = dropTarget?.index === index && dropTarget?.position === 'after';

  return (
    <div
      ref={registerRef}
      data-track-index={index}
      onDragOver={(e) => onDragOver(e, index)}
      onDrop={(e) => onDrop(e, index)}
      onDragEnd={onDragEnd}
      onDoubleClick={() => onPlay(item, index)}
      className={cn(
        'relative group flex items-center gap-2.5 sm:gap-3 px-2.5 sm:px-4 py-2.5 border-b border-white/[0.04] last:border-b-0 transition-colors duration-150 select-none will-change-transform',
        isDragging
          ? 'opacity-40 scale-[0.99] border border-dashed border-[#5e6ad2]/50 bg-[#5e6ad2]/5 rounded-lg'
          : isCurrent
            ? 'bg-[#5e6ad2]/10 hover:bg-[#5e6ad2]/15'
            : 'hover:bg-white/[0.03]',
      )}
    >
      {/* Active indicator line */}
      {isCurrent && !isDragging && (
        <span className="absolute left-0 top-1.5 bottom-1.5 w-0.5 bg-[#5e6ad2] rounded-r z-10" />
      )}

      {/* Drop indicator lines */}
      {isDropBefore && (
        <div className="absolute -top-0.5 left-2 right-2 h-0.5 bg-[#5e6ad2] rounded-full shadow-[0_0_8px_#8590ea] pointer-events-none z-20" />
      )}
      {isDropAfter && (
        <div className="absolute -bottom-0.5 left-2 right-2 h-0.5 bg-[#5e6ad2] rounded-full shadow-[0_0_8px_#8590ea] pointer-events-none z-20" />
      )}

      {/* Drag handle */}
      <Tooltip content="드래그하여 순서 변경" side="top">
        <div
          draggable
          onDragStart={(e) => onDragStart(e, index)}
          onTouchStart={(e) => onTouchStart(e, index)}
          onTouchMove={onTouchMove}
          onTouchEnd={onTouchEnd}
          onClick={(e) => e.stopPropagation()}
          className="p-1 text-neutral-600 hover:text-neutral-300 active:text-[#8590ea] cursor-grab active:cursor-grabbing rounded hover:bg-white/[0.06] transition-colors touch-none shrink-0"
          aria-label="순서 변경"
        >
          <GripVertical className="w-4 h-4" />
        </div>
      </Tooltip>

      {/* Index / Play button */}
      <button
        type="button"
        onClick={() => onPlay(item, index)}
        aria-label={isCurrent && isPlaying ? '일시정지' : '재생'}
        className="w-7 h-7 flex items-center justify-center shrink-0 rounded-md hover:bg-white/[0.06] transition-colors cursor-pointer"
      >
        {isCurrent && isPlaying ? (
          <Pause className="w-3.5 h-3.5 text-[#8590ea] fill-current" />
        ) : (
          <>
            <span
              className={cn(
                'text-xs group-hover:hidden',
                isCurrent ? 'text-[#8590ea] font-semibold' : 'text-neutral-500',
              )}
            >
              {index + 1}
            </span>
            <Play className="w-3.5 h-3.5 text-white fill-current hidden group-hover:block ml-0.5" />
          </>
        )}
      </button>

      {/* Artwork + Title / Artist */}
      <div
        className="flex items-center gap-3 min-w-0 flex-1 cursor-pointer"
        onClick={() => onPlay(item, index)}
      >
        <TrackArtwork
          trackId={track.id}
          hasArtwork={track.hasArtwork}
          artworkUrl={track.artworkUrl}
          title={track.title}
          size="sm"
        />
        <div className="min-w-0 flex-1">
          <p
            className={cn(
              'text-sm font-medium truncate',
              isCurrent ? 'text-[#8590ea]' : 'text-neutral-100',
            )}
          >
            {track.title || track.fileName}
          </p>
          <p className="text-xs text-neutral-400 truncate">
            {track.artist || '알 수 없는 아티스트'}
          </p>
        </div>
      </div>

      {/* Album (hidden on mobile) */}
      <div className="hidden md:block w-44 lg:w-56 text-xs text-neutral-400 truncate shrink-0">
        {track.album || '-'}
      </div>

      {/* Duration */}
      <div className="w-12 text-right text-xs text-neutral-400 tabular-nums shrink-0">
        {formatDurationMs(track.durationMs)}
      </div>

      {/* Row Actions */}
      <div className="flex items-center gap-1 shrink-0">
        <Tooltip content="대기열에 추가" side="top">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onAddToQueue(item);
            }}
            aria-label={`${track.title || track.fileName} 대기열에 추가`}
            className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
          >
            <ListPlus className="w-4 h-4" />
          </button>
        </Tooltip>

        <Tooltip content="플레이리스트에서 제거" side="top">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onRemove(item);
            }}
            aria-label={`${track.title || track.fileName} 플레이리스트에서 제거`}
            className="p-1.5 rounded-lg text-neutral-400 hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </Tooltip>
      </div>
    </div>
  );
};
