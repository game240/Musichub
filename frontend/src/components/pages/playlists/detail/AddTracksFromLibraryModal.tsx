import React, { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, Plus } from 'lucide-react';
import { playlistApi } from '../../../../api/playlistApi';
import type { MusicFileDto } from '../../../../types/music';
import { Modal } from '../../../organisms/Modal';
import { SearchInput } from '../../../molecules/SearchInput';
import { InfiniteScrollStatus } from '../../../molecules/InfiniteScrollStatus';
import { TrackArtwork } from '../../../molecules/TrackArtwork';
import { Button } from '../../../atoms/Button';
import { Spinner } from '../../../atoms/Spinner';
import { formatDurationMs } from '../../../../utils/formatTime';
import { useInfiniteMusicFiles } from '../../../../utils/useInfiniteMusicFiles';
import { toast } from '../../../../stores/toastStore';
import { cn } from '../../../../utils/cn';

export interface AddTracksFromLibraryModalProps {
  isOpen: boolean;
  onClose: () => void;
  playlistId: number;
  playlistName: string;
}

interface AddTracksFromLibraryContentProps {
  playlistId: number;
  playlistName: string;
  onClose: () => void;
}

const AddTracksFromLibraryContent: React.FC<AddTracksFromLibraryContentProps> = ({
  playlistId,
  playlistName,
  onClose,
}) => {
  const queryClient = useQueryClient();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<number[]>([]);

  const {
    tracks,
    totalTrackCount,
    normalizedSearch,
    isLoading,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
    loadMoreRef,
    scrollContainerRef,
  } = useInfiniteMusicFiles({
    searchQuery,
    rootMargin: '120px 0px',
    useScrollContainerRoot: true,
  });

  const addMutation = useMutation({
    mutationFn: (musicFileIds: number[]) => playlistApi.addTracks(playlistId, musicFileIds),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['playlists'] });
      queryClient.invalidateQueries({ queryKey: ['playlist', playlistId] });
      toast.success(`'${playlistName}'에 ${res.addedCount}곡을 추가했습니다.`);
      onClose();
    },
    onError: () => {
      toast.error('곡을 추가하지 못했습니다.');
    },
  });

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const toggleTrack = (track: MusicFileDto) => {
    setSelectedIds((prev) =>
      prev.includes(track.id) ? prev.filter((id) => id !== track.id) : [...prev, track.id],
    );
  };

  const handleSubmit = () => {
    if (selectedIds.length === 0 || addMutation.isPending) return;
    addMutation.mutate(selectedIds);
  };

  return (
    <div className="space-y-4">
      <SearchInput
        value={searchQuery}
        onChange={setSearchQuery}
        placeholder="제목, 아티스트, 앨범 검색..."
      />

      <div
        ref={scrollContainerRef}
        className="max-h-80 overflow-y-auto rounded-xl border border-white/[0.08] bg-black/20"
      >
        {isLoading ? (
          <div className="py-12 flex items-center justify-center">
            <Spinner size="md" />
          </div>
        ) : tracks.length === 0 ? (
          <div className="py-10 text-center text-xs text-neutral-500">
            {normalizedSearch.length > 0
              ? '검색 결과가 없습니다.'
              : '보관함에 등록된 음원이 없습니다.'}
          </div>
        ) : (
          <>
            <div className="divide-y divide-white/[0.04]">
              {tracks.map((track) => {
                const isSelected = selectedSet.has(track.id);
                return (
                  <button
                    key={track.id}
                    type="button"
                    onClick={() => toggleTrack(track)}
                    className={cn(
                      'w-full flex items-center gap-3 px-3 py-2.5 text-left transition-colors cursor-pointer',
                      isSelected ? 'bg-[#5e6ad2]/15' : 'hover:bg-white/[0.04]',
                    )}
                  >
                    <div
                      className={cn(
                        'w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors',
                        isSelected
                          ? 'bg-[#5e6ad2] border-[#5e6ad2] text-white'
                          : 'border-white/20 text-transparent',
                      )}
                    >
                      <Check className="w-3.5 h-3.5" />
                    </div>

                    <TrackArtwork
                      trackId={track.id}
                      hasArtwork={track.hasArtwork}
                      artworkUrl={track.artworkUrl}
                      title={track.title}
                      size="sm"
                    />

                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium text-neutral-100 truncate">
                        {track.title || track.fileName}
                      </div>
                      <div className="text-xs text-neutral-400 truncate">
                        {track.artist || '알 수 없는 아티스트'}
                      </div>
                    </div>

                    <span className="text-xs text-neutral-500 tabular-nums shrink-0">
                      {formatDurationMs(track.durationMs)}
                    </span>
                  </button>
                );
              })}
            </div>
            <InfiniteScrollStatus
              hasMore={hasNextPage}
              isLoading={isFetchingNextPage}
              isError={isFetchNextPageError}
              onRetry={() => fetchNextPage()}
              loadingLabel="음원을 더 불러오는 중..."
              errorLabel="음원을 더 불러오지 못했습니다."
              idleLabel={`스크롤하면 다음 음원을 불러옵니다 (${tracks.length} / ${totalTrackCount})`}
            />
            {hasNextPage ? (
              <div ref={loadMoreRef} className="h-1 w-full" aria-hidden="true" />
            ) : null}
          </>
        )}
      </div>

      <div className="flex items-center justify-between gap-3 pt-1">
        <span className="text-xs text-neutral-400">
          {selectedIds.length > 0 ? `${selectedIds.length}곡 선택됨` : '추가할 곡을 선택하세요'}
        </span>
        <div className="flex items-center gap-2">
          <Button type="button" variant="ghost" onClick={onClose} disabled={addMutation.isPending}>
            취소
          </Button>
          <Button
            type="button"
            variant="primary"
            onClick={handleSubmit}
            disabled={selectedIds.length === 0}
            isLoading={addMutation.isPending}
          >
            <Plus className="w-4 h-4" />
            <span>추가하기</span>
          </Button>
        </div>
      </div>
    </div>
  );
};

export const AddTracksFromLibraryModal: React.FC<AddTracksFromLibraryModalProps> = ({
  isOpen,
  onClose,
  playlistId,
  playlistName,
}) => {
  return (
    <Modal isOpen={isOpen} onClose={onClose} title="보관함에서 곡 추가" maxWidth="md">
      {isOpen ? (
        <AddTracksFromLibraryContent
          playlistId={playlistId}
          playlistName={playlistName}
          onClose={onClose}
        />
      ) : null}
    </Modal>
  );
};
