import React from 'react';
import { Music, Play, Shuffle } from 'lucide-react';
import type { MusicFileDto } from '../../../../types/music';
import { TrackRow } from './TrackRow';
import { EmptyState } from '../../../molecules/EmptyState';
import { Checkbox } from '../../../atoms/Checkbox';
import { Spinner } from '../../../atoms/Spinner';

export interface TrackTableProps {
  tracks: MusicFileDto[];
  totalCount?: number;
  currentTrackId?: number;
  isPlaying: boolean;
  isShuffleLoading?: boolean;
  downloadingTrackId?: number | null;
  selectedTrackIds?: Set<number>;
  isSelectionMode?: boolean;
  onPlay: (track: MusicFileDto) => void;
  onPlayAll?: () => void;
  onShufflePlay?: () => void;
  onAddToQueue: (track: MusicFileDto) => void;
  onAddToPlaylist?: (track: MusicFileDto) => void;
  onEdit: (track: MusicFileDto) => void;
  onEditAudio?: (track: MusicFileDto) => void;
  onDelete: (track: MusicFileDto) => void;
  onDownload: (track: MusicFileDto) => void;
  onUploadClick: () => void;
  onToggleSelect?: (track: MusicFileDto, event: React.MouseEvent) => void;
  onToggleSelectAll?: () => void;
  isFiltered?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyActionLabel?: string;
  footer?: React.ReactNode;
}

export const TrackTable: React.FC<TrackTableProps> = ({
  tracks,
  totalCount,
  currentTrackId,
  isPlaying,
  isShuffleLoading = false,
  downloadingTrackId,
  selectedTrackIds = new Set(),
  isSelectionMode = false,
  onPlay,
  onPlayAll,
  onShufflePlay,
  onAddToQueue,
  onAddToPlaylist,
  onEdit,
  onEditAudio,
  onDelete,
  onDownload,
  onUploadClick,
  onToggleSelect,
  onToggleSelectAll,
  isFiltered = false,
  emptyTitle,
  emptyDescription,
  emptyActionLabel,
  footer,
}) => {
  if (tracks.length === 0) {
    if (isFiltered) {
      return (
        <EmptyState title="검색 결과가 없습니다" description="검색어를 변경하여 다시 찾아보세요." />
      );
    }
    return (
      <EmptyState
        title={emptyTitle || '보관함에 등록된 음원이 없습니다'}
        description={
          emptyDescription ||
          '소장하고 계신 MP3, FLAC, M4A 오디오 파일을 업로드하여 스트리밍을 시작해보세요.'
        }
        actionLabel={emptyActionLabel !== undefined ? emptyActionLabel : '첫 음원 업로드하기'}
        onAction={onUploadClick}
      />
    );
  }

  const displayTotalCount = totalCount ?? tracks.length;
  const isAllSelected = tracks.length > 0 && tracks.every((t) => selectedTrackIds.has(t.id));
  const isIndeterminate = !isAllSelected && tracks.some((t) => selectedTrackIds.has(t.id));
  const showMasterCheckbox = isSelectionMode || isAllSelected || isIndeterminate;

  return (
    <div className="w-full rounded-xl border border-white/[0.08] bg-[#0f1011] shadow-2xl overflow-hidden">
      {(onPlayAll || onShufflePlay) && (
        <div className="flex items-center justify-between gap-3 px-3 sm:px-4 py-2.5 border-b border-white/[0.08] bg-white/[0.025]">
          <span className="text-xs text-neutral-400 border border-white/10 bg-white/[0.03] px-2.5 py-1.5 rounded-md inline-flex items-center gap-1.5 min-w-0">
            <Music className="w-3.5 h-3.5 text-[#5e6ad2] shrink-0" />
            <span className="truncate">
              {isFiltered ? `검색 결과 ${displayTotalCount}곡` : `총 ${displayTotalCount}곡`}
            </span>
          </span>

          <div className="inline-flex items-center rounded-lg border border-white/[0.08] bg-white/[0.03] p-0.5 shrink-0">
            {onPlayAll && (
              <button
                type="button"
                onClick={onPlayAll}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium text-neutral-200 hover:text-white hover:bg-white/[0.07] transition-colors cursor-pointer whitespace-nowrap"
              >
                <Play className="w-3 h-3 fill-current text-[#8590ea]" />
                <span>전체 재생</span>
              </button>
            )}
            {onPlayAll && onShufflePlay && (
              <span className="w-px h-3.5 bg-white/[0.08]" aria-hidden="true" />
            )}
            {onShufflePlay && (
              <button
                type="button"
                onClick={onShufflePlay}
                disabled={isShuffleLoading}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium text-neutral-300 hover:text-white hover:bg-white/[0.07] transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60 disabled:cursor-wait"
              >
                {isShuffleLoading ? (
                  <Spinner size="sm" className="w-3 h-3 text-[#8590ea]" />
                ) : (
                  <Shuffle className="w-3 h-3 text-neutral-400" />
                )}
                <span>
                  셔플<span className="hidden sm:inline"> 재생</span>
                </span>
              </button>
            )}
          </div>
        </div>
      )}

      <div className="w-full overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="group/head border-b border-white/[0.06] text-[11px] font-medium text-neutral-400 bg-white/[0.015]">
              <th
                className="py-2.5 px-1 sm:px-3 w-10 sm:w-14 text-center select-none cursor-pointer transition-colors duration-150 hover:bg-white/[0.02]"
                onClick={() => {
                  if (onToggleSelectAll && tracks.length > 0) {
                    onToggleSelectAll();
                  }
                }}
                title={
                  tracks.length === 0 ? undefined : isAllSelected ? '전체 선택 해제' : '전체 선택'
                }
              >
                <div
                  className="w-7 h-7 mx-auto flex items-center justify-center"
                  onClick={(e) => e.stopPropagation()}
                >
                  {showMasterCheckbox ? (
                    <Checkbox
                      checked={isAllSelected}
                      indeterminate={isIndeterminate}
                      onChange={() => {
                        if (onToggleSelectAll) {
                          onToggleSelectAll();
                        }
                      }}
                      aria-label="전체 트랙 선택"
                    />
                  ) : (
                    <>
                      <span className="hidden sm:inline sm:group-hover/head:hidden">#</span>
                      <div className="flex sm:hidden sm:group-hover/head:flex items-center justify-center">
                        <Checkbox
                          checked={false}
                          onChange={() => {
                            if (onToggleSelectAll) {
                              onToggleSelectAll();
                            }
                          }}
                          aria-label="전체 트랙 선택"
                        />
                      </div>
                    </>
                  )}
                </div>
              </th>
              <th className="py-2.5 px-2 sm:px-4">곡 제목 / 아티스트</th>
              <th className="py-2.5 px-4 hidden md:table-cell">앨범</th>
              <th className="py-2.5 px-4 hidden sm:table-cell">재생 시간</th>
              <th className="py-2.5 px-4 hidden lg:table-cell">파일 크기</th>
              <th className="py-2.5 px-2 sm:px-4 text-center sm:text-right w-14 sm:w-28" />
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.04]">
            {tracks.map((track, idx) => (
              <TrackRow
                key={track.id}
                track={track}
                index={idx}
                isCurrent={track.id === currentTrackId}
                isPlaying={isPlaying}
                isDownloading={track.id === downloadingTrackId}
                isSelected={selectedTrackIds.has(track.id)}
                isSelectionMode={isSelectionMode}
                onPlay={onPlay}
                onAddToQueue={onAddToQueue}
                onAddToPlaylist={onAddToPlaylist}
                onEdit={onEdit}
                onEditAudio={onEditAudio}
                onDelete={onDelete}
                onDownload={onDownload}
                onToggleSelect={onToggleSelect}
              />
            ))}
          </tbody>
        </table>
      </div>
      {footer}
    </div>
  );
};
