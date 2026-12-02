import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  Play,
  Pause,
  Trash2,
  ListPlus,
  FolderPlus,
  Pencil,
  Scissors,
  Download,
  MoreVertical,
} from 'lucide-react';
import type { MusicFileDto } from '../../../../types/music';
import { TrackArtwork } from '../../../molecules/TrackArtwork';
import { formatDurationMs } from '../../../../utils/formatTime';
import { formatBytes } from '../../../../utils/formatBytes';
import { Tooltip } from '../../../atoms/Tooltip';
import { Spinner } from '../../../atoms/Spinner';
import { Checkbox } from '../../../atoms/Checkbox';
import { cn } from '../../../../utils/cn';

export interface TrackRowProps {
  track: MusicFileDto;
  index: number;
  isCurrent: boolean;
  isPlaying: boolean;
  isDownloading?: boolean;
  isSelected?: boolean;
  isSelectionMode?: boolean;
  onPlay: (track: MusicFileDto) => void;
  onAddToQueue: (track: MusicFileDto) => void;
  onAddToPlaylist?: (track: MusicFileDto) => void;
  onEdit: (track: MusicFileDto) => void;
  onEditAudio?: (track: MusicFileDto) => void;
  onDelete: (track: MusicFileDto) => void;
  onDownload: (track: MusicFileDto) => void;
  onToggleSelect?: (track: MusicFileDto, event: React.MouseEvent) => void;
}

export const TrackRow: React.FC<TrackRowProps> = ({
  track,
  index,
  isCurrent,
  isPlaying,
  isDownloading = false,
  isSelected = false,
  isSelectionMode = false,
  onPlay,
  onAddToQueue,
  onAddToPlaylist,
  onEdit,
  onEditAudio,
  onDelete,
  onDownload,
  onToggleSelect,
}) => {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [menuPosition, setMenuPosition] = useState<{
    top: number;
    right: number;
    openUpward: boolean;
  } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isMenuOpen) {
      return;
    }

    const handleOutsideClick = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (
        menuRef.current &&
        !menuRef.current.contains(target) &&
        triggerRef.current &&
        !triggerRef.current.contains(target)
      ) {
        setIsMenuOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsMenuOpen(false);
      }
    };

    const handleViewportChange = () => {
      setIsMenuOpen(false);
    };

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('touchstart', handleOutsideClick);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleViewportChange, true);
    window.addEventListener('resize', handleViewportChange);

    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('touchstart', handleOutsideClick);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleViewportChange, true);
      window.removeEventListener('resize', handleViewportChange);
    };
  }, [isMenuOpen]);

  const handleToggleMenu = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (isMenuOpen) {
      setIsMenuOpen(false);
      return;
    }

    const rect = e.currentTarget.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUpward = spaceBelow < 220 && rect.top > 220;
    setMenuPosition({
      top: openUpward ? rect.top - 6 : rect.bottom + 6,
      right: Math.max(12, window.innerWidth - rect.right),
      openUpward,
    });
    setIsMenuOpen(true);
  };

  const handleRowClick = (e: React.MouseEvent) => {
    if (isSelectionMode && onToggleSelect) {
      onToggleSelect(track, e);
    }
  };

  const showCheckboxAlways = isSelectionMode || isSelected;

  return (
    <tr
      onClick={handleRowClick}
      onDoubleClick={(e) => {
        if (!isSelectionMode) {
          onPlay(track);
        } else {
          e.preventDefault();
        }
      }}
      className={cn(
        'group border-b border-white/[0.04] transition-colors duration-150 select-none',
        isSelectionMode && 'cursor-pointer',
        isSelected
          ? 'bg-[#5e6ad2]/15 hover:bg-[#5e6ad2]/20'
          : isCurrent
            ? 'bg-[#5e6ad2]/10 hover:bg-[#5e6ad2]/15 has-[td:first-child:hover]:bg-[#5e6ad2]/10'
            : 'hover:bg-white/[0.03] has-[td:first-child:hover]:bg-transparent',
      )}
    >
      {/* Index & Play button / Checkbox */}
      <td
        className={cn(
          'w-10 sm:w-14 py-2.5 px-1 sm:px-3 text-center select-none relative transition-colors duration-150',
          'cursor-pointer hover:bg-white/[0.03]',
          isSelected || isCurrent ? 'bg-transparent' : 'bg-[#0f1011]',
        )}
        onClick={(e) => {
          e.stopPropagation();
          if (onToggleSelect) {
            onToggleSelect(track, e);
          }
        }}
        title={isSelected ? '선택 해제' : '선택'}
      >
        {/* Left active line for current or selected */}
        {isSelected ? (
          <span className="absolute left-0 top-1.5 bottom-1.5 w-0.5 bg-[#8590ea] rounded-r z-20" />
        ) : isCurrent ? (
          <span className="absolute left-0 top-1.5 bottom-1.5 w-0.5 bg-[#5e6ad2] rounded-r z-20" />
        ) : null}

        <div className="w-7 h-7 mx-auto relative flex items-center justify-center">
          {/* Checkbox: Always shown if selected or in selection mode */}
          {showCheckboxAlways ? (
            <div
              className="flex items-center justify-center"
              onClick={(e) => {
                e.stopPropagation();
              }}
            >
              <Checkbox
                checked={isSelected}
                onChange={(_, e) => {
                  if (onToggleSelect) {
                    onToggleSelect(track, e as unknown as React.MouseEvent);
                  }
                }}
                aria-label={`${track.title || track.fileName} 선택`}
              />
            </div>
          ) : (
            <>
              {/* Checkbox on desktop hover (when not in selection mode) */}
              <div
                className="hidden sm:group-hover:flex items-center justify-center z-10"
                onClick={(e) => {
                  e.stopPropagation();
                }}
              >
                <Checkbox
                  checked={isSelected}
                  onChange={(_, e) => {
                    if (onToggleSelect) {
                      onToggleSelect(track, e as unknown as React.MouseEvent);
                    }
                  }}
                  aria-label={`${track.title || track.fileName} 선택`}
                />
              </div>

              {/* Desktop track number or equalizer */}
              <div className="hidden sm:flex sm:group-hover:hidden items-center justify-center">
                {isCurrent && isPlaying ? (
                  <div className="flex items-end justify-center gap-0.5 h-3.5 w-3.5">
                    <span className="w-0.5 bg-[#8590ea] h-full animate-bounce" />
                    <span className="w-0.5 bg-[#8590ea] h-2/3 animate-bounce [animation-delay:0.2s]" />
                    <span className="w-0.5 bg-[#8590ea] h-4/5 animate-bounce [animation-delay:0.4s]" />
                  </div>
                ) : (
                  <span
                    className={cn(
                      'text-xs',
                      isCurrent ? 'text-[#8590ea] font-semibold' : 'text-neutral-500',
                    )}
                  >
                    {index + 1}
                  </span>
                )}
              </div>

              {/* Mobile Play/Pause Button */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onPlay(track);
                }}
                aria-label={isCurrent && isPlaying ? '일시정지' : '재생'}
                className={cn(
                  'w-7 h-7 flex sm:hidden items-center justify-center rounded-full shadow-md cursor-pointer transition-colors',
                  isCurrent
                    ? 'text-white bg-[#5e6ad2] hover:bg-[#6f7cf4]'
                    : 'text-neutral-300 bg-white/[0.08] hover:bg-white/[0.15]',
                )}
              >
                {isCurrent && isPlaying ? (
                  <Pause className="w-3.5 h-3.5 fill-current" />
                ) : (
                  <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                )}
              </button>
            </>
          )}
        </div>
      </td>

      {/* Artwork + Title & Artist */}
      <td className="py-2.5 px-2 sm:px-4">
        <div
          className="flex items-center gap-2.5 sm:gap-3 cursor-pointer"
          onClick={(e) => {
            if (isSelectionMode) {
              // In selection mode, clicking anywhere in the track area toggles the checkbox only
              e.stopPropagation();
              if (onToggleSelect) {
                onToggleSelect(track, e);
              }
            } else {
              onPlay(track);
            }
          }}
        >
          <TrackArtwork
            trackId={track.id}
            hasArtwork={track.hasArtwork}
            artworkUrl={track.artworkUrl}
            title={track.title}
            size="md"
          />
          <div className="min-w-0 max-w-[190px] sm:max-w-xs md:max-w-md">
            <p
              className={cn(
                'text-sm font-medium truncate',
                isCurrent ? 'text-[#8590ea] font-semibold' : 'text-neutral-100',
              )}
            >
              {track.title || track.fileName}
            </p>
            <p className="text-xs text-neutral-400 truncate">
              {track.artist || '알 수 없는 아티스트'}
            </p>
          </div>
        </div>
      </td>

      {/* Album */}
      <td className="py-2.5 px-4 hidden md:table-cell">
        <span className="text-xs text-neutral-400 truncate max-w-xs block">
          {track.album?.trim() || '-'}
        </span>
      </td>

      {/* Duration */}
      <td className="py-2.5 px-4 text-xs text-neutral-400 hidden sm:table-cell">
        {formatDurationMs(track.durationMs)}
      </td>

      {/* File Size */}
      <td className="py-2.5 px-4 text-xs text-neutral-500 hidden lg:table-cell">
        {formatBytes(track.fileSize)}
      </td>

      {/* Actions */}
      <td className="w-14 sm:w-28 py-2.5 px-2 sm:px-4 text-center sm:text-right relative">
        <div className="flex items-center justify-center sm:justify-end gap-1">
          {/* Quick queue & playlist actions on desktop hover */}
          <div
            className={cn(
              'hidden sm:flex items-center gap-1 transition-opacity',
              isMenuOpen ? 'opacity-100' : 'opacity-0 group-hover:opacity-100',
            )}
          >
            <Tooltip content="재생목록에 추가" side="top">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onAddToQueue(track);
                }}
                className="p-1.5 text-neutral-400 hover:text-white rounded-lg hover:bg-white/[0.06] transition-colors cursor-pointer"
              >
                <ListPlus className="w-4 h-4" />
              </button>
            </Tooltip>
            {onAddToPlaylist && (
              <Tooltip content="플레이리스트에 추가" side="top">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onAddToPlaylist(track);
                  }}
                  className="p-1.5 text-neutral-400 hover:text-white rounded-lg hover:bg-white/[0.06] transition-colors cursor-pointer"
                >
                  <FolderPlus className="w-4 h-4" />
                </button>
              </Tooltip>
            )}
          </div>

          {/* Vertical more menu trigger (far right) */}
          <Tooltip content="더보기" side="top">
            <button
              ref={triggerRef}
              type="button"
              onClick={handleToggleMenu}
              aria-label="음원 메뉴 열기"
              aria-expanded={isMenuOpen}
              className={cn(
                'p-1.5 rounded-lg transition-colors cursor-pointer',
                isMenuOpen
                  ? 'text-white bg-white/[0.1]'
                  : 'text-neutral-500 sm:group-hover:text-neutral-300 hover:text-white hover:bg-white/[0.08]',
              )}
            >
              {isDownloading ? (
                <Spinner size="sm" className="w-4 h-4 text-[#8590ea]" />
              ) : (
                <MoreVertical className="w-4 h-4" />
              )}
            </button>
          </Tooltip>
        </div>

        {/* Dropdown menu via portal to prevent overflow-x-auto clipping */}
        {isMenuOpen &&
          menuPosition &&
          typeof document !== 'undefined' &&
          createPortal(
            <div
              ref={menuRef}
              style={{
                top: menuPosition.top,
                right: menuPosition.right,
                transform: menuPosition.openUpward ? 'translateY(-100%)' : undefined,
              }}
              className="fixed z-[90] w-44 bg-[#0f1011]/95 border border-white/[0.1] rounded-xl shadow-2xl p-1.5 flex flex-col gap-0.5 backdrop-blur-2xl animate-fade-in text-left"
            >
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsMenuOpen(false);
                  onDownload(track);
                }}
                disabled={isDownloading}
                className="flex items-center gap-2.5 px-3 py-2 text-xs text-neutral-300 hover:text-white rounded-lg hover:bg-white/[0.06] transition-colors cursor-pointer disabled:opacity-50"
              >
                {isDownloading ? (
                  <Spinner size="sm" className="w-3.5 h-3.5 text-[#8590ea]" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span>음원 다운로드</span>
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsMenuOpen(false);
                  onAddToQueue(track);
                }}
                className="flex sm:hidden items-center gap-2.5 px-3 py-2 text-xs text-neutral-300 hover:text-white rounded-lg hover:bg-white/[0.06] transition-colors cursor-pointer"
              >
                <ListPlus className="w-3.5 h-3.5" />
                <span>재생목록에 추가</span>
              </button>

              {onAddToPlaylist && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsMenuOpen(false);
                    onAddToPlaylist(track);
                  }}
                  className="flex sm:hidden items-center gap-2.5 px-3 py-2 text-xs text-neutral-300 hover:text-white rounded-lg hover:bg-white/[0.06] transition-colors cursor-pointer"
                >
                  <FolderPlus className="w-3.5 h-3.5" />
                  <span>플레이리스트에 추가</span>
                </button>
              )}

              {onEditAudio && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsMenuOpen(false);
                    onEditAudio(track);
                  }}
                  className="flex items-center gap-2.5 px-3 py-2 text-xs text-neutral-300 hover:text-white rounded-lg hover:bg-white/[0.06] transition-colors cursor-pointer"
                >
                  <Scissors className="w-3.5 h-3.5" />
                  <span>음원 편집</span>
                </button>
              )}

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsMenuOpen(false);
                  onEdit(track);
                }}
                className="flex items-center gap-2.5 px-3 py-2 text-xs text-neutral-300 hover:text-white rounded-lg hover:bg-white/[0.06] transition-colors cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>정보 수정</span>
              </button>

              <div className="h-px bg-white/[0.06] my-1" />

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsMenuOpen(false);
                  onDelete(track);
                }}
                className="flex items-center gap-2.5 px-3 py-2 text-xs text-red-400 hover:text-red-300 rounded-lg hover:bg-red-500/10 transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>음원 삭제</span>
              </button>
            </div>,
            document.body,
          )}
      </td>
    </tr>
  );
};
