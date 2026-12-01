import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Clock,
  ListMusic,
  Music,
  Pencil,
  Play,
  Plus,
  Shuffle,
  Trash2,
} from 'lucide-react';
import { playlistApi } from '../../../../api/playlistApi';
import type { PlaylistDetailDto, PlaylistItemDto } from '../../../../types/playlist';
import { usePlayerStore } from '../../../../stores/playerStore';
import { toast } from '../../../../stores/toastStore';
import { useVerticalDragAndDrop } from '../../../../utils/useVerticalDragAndDrop';
import { useFlipList } from '../../../../utils/useFlipList';
import { Button } from '../../../atoms/Button';
import { Skeleton } from '../../../atoms/Skeleton';
import { EmptyState } from '../../../molecules/EmptyState';
import { ConfirmDialog } from '../../../organisms/ConfirmDialog';
import { PlaylistCoverArt } from '../PlaylistCoverArt';
import { PlaylistFormModal } from '../PlaylistFormModal';
import { PlaylistTrackRow } from './PlaylistTrackRow';
import { AddTracksFromLibraryModal } from './AddTracksFromLibraryModal';

export interface PlaylistDetailPageProps {
  playlistId: number;
  onBack: () => void;
}

function formatTotalDuration(totalMs: number): string {
  if (!totalMs || totalMs <= 0) return '0분';
  const totalSeconds = Math.floor(totalMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${hours}시간 ${minutes}분`;
  }
  if (minutes > 0) {
    return `${minutes}분 ${seconds}초`;
  }
  return `${seconds}초`;
}

export const PlaylistDetailPage: React.FC<PlaylistDetailPageProps> = ({ playlistId, onBack }) => {
  const queryClient = useQueryClient();
  const {
    currentTrack,
    queue,
    shuffledQueue,
    queueSlotIds,
    shuffledSlotIds,
    playbackContext,
    queueIndex,
    isShuffle,
    isPlaying,
    playTrack,
    togglePlay,
    addToQueue,
  } = usePlayerStore();

  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [isAddTracksModalOpen, setIsAddTracksModalOpen] = useState(false);

  const {
    data: playlist,
    isLoading,
    isError,
  } = useQuery({
    queryKey: ['playlist', playlistId],
    queryFn: () => playlistApi.getPlaylistDetail(playlistId),
  });

  const items = useMemo(() => playlist?.items ?? [], [playlist?.items]);
  const tracks = useMemo(() => items.map((item) => item.track), [items]);

  const itemKeys = useMemo(() => items.map((item) => item.itemId), [items]);
  const { containerRef, registerItemRef } = useFlipList(itemKeys);

  const updateMutation = useMutation({
    mutationFn: (values: { name: string; description: string | null }) =>
      playlistApi.updatePlaylist(playlistId, values),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['playlists'] });
      queryClient.invalidateQueries({ queryKey: ['playlist', playlistId] });
      toast.success('플레이리스트 정보를 수정했습니다.');
      setIsEditModalOpen(false);
    },
    onError: () => {
      toast.error('플레이리스트 수정에 실패했습니다.');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => playlistApi.deletePlaylist(playlistId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['playlists'] });
      queryClient.removeQueries({ queryKey: ['playlist', playlistId] });
      toast.success('플레이리스트를 삭제했습니다.');
      setIsDeleteDialogOpen(false);
      onBack();
    },
    onError: () => {
      toast.error('플레이리스트 삭제에 실패했습니다.');
    },
  });

  const removeTrackMutation = useMutation({
    mutationFn: (itemId: number) => playlistApi.removeTrack(playlistId, itemId),
    onMutate: async (itemId) => {
      await queryClient.cancelQueries({ queryKey: ['playlist', playlistId] });
      const prev = queryClient.getQueryData<PlaylistDetailDto>(['playlist', playlistId]);
      if (prev) {
        const nextItems = prev.items
          .filter((it) => it.itemId !== itemId)
          .map((it, idx) => ({ ...it, position: idx }));
        queryClient.setQueryData<PlaylistDetailDto>(['playlist', playlistId], {
          ...prev,
          trackCount: nextItems.length,
          totalDurationMs: nextItems.reduce((sum, it) => sum + (it.track.durationMs ?? 0), 0),
          items: nextItems,
        });
      }
      return { prev };
    },
    onError: (_err, _itemId, context) => {
      if (context?.prev) {
        queryClient.setQueryData(['playlist', playlistId], context.prev);
      }
      toast.error('곡을 제거하지 못했습니다.');
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['playlists'] });
      queryClient.invalidateQueries({ queryKey: ['playlist', playlistId] });
    },
  });

  const reorderMutation = useMutation({
    mutationFn: (orderedItemIds: number[]) => playlistApi.reorderTracks(playlistId, orderedItemIds),
    onError: (_err, _vars, context: { prev?: PlaylistDetailDto } | undefined) => {
      if (context?.prev) {
        queryClient.setQueryData(['playlist', playlistId], context.prev);
      }
      toast.error('트랙 순서를 변경하지 못했습니다.');
      queryClient.invalidateQueries({ queryKey: ['playlist', playlistId] });
    },
    onSuccess: (updated) => {
      queryClient.setQueryData(['playlist', playlistId], updated);
      queryClient.invalidateQueries({ queryKey: ['playlists'] });
    },
  });

  const handleReorder = (fromIndex: number, toIndex: number) => {
    if (!playlist || fromIndex === toIndex) return;
    const prevSnapshot = queryClient.getQueryData<PlaylistDetailDto>(['playlist', playlistId]);

    const nextItems = [...playlist.items];
    const [moved] = nextItems.splice(fromIndex, 1);
    nextItems.splice(toIndex, 0, moved);
    const reindexed = nextItems.map((it, idx) => ({ ...it, position: idx }));

    queryClient.setQueryData<PlaylistDetailDto>(['playlist', playlistId], {
      ...playlist,
      items: reindexed,
    });

    reorderMutation.mutate(
      reindexed.map((it) => it.itemId),
      {
        onError: () => {
          if (prevSnapshot) {
            queryClient.setQueryData(['playlist', playlistId], prevSnapshot);
          }
        },
      },
    );
  };

  const {
    draggingIndex,
    dropTarget,
    handleDragStart,
    handleDragOver,
    handleDrop,
    handleDragEnd,
    handleTouchStart,
    handleTouchMove,
    handleTouchEnd,
  } = useVerticalDragAndDrop({
    onReorder: handleReorder,
    containerRef,
  });

  const isPlayingThisPlaylistExact = useMemo(() => {
    if (isShuffle || tracks.length === 0 || queue.length !== tracks.length) {
      return false;
    }
    return queue.every((t, idx) => t.id === tracks[idx]?.id);
  }, [isShuffle, queue, tracks]);

  const activeQueue = isShuffle && shuffledQueue.length > 0 ? shuffledQueue : queue;
  const activeSlotIds = isShuffle && shuffledQueue.length > 0 ? shuffledSlotIds : queueSlotIds;

  const isRowCurrent = (item: PlaylistItemDto, idx: number) => {
    if (!currentTrack) return false;
    if (playbackContext?.type === 'playlist') {
      if (playbackContext.playlistId !== playlistId) {
        return false;
      }
      return (
        activeSlotIds[queueIndex] === item.itemId && activeQueue[queueIndex]?.id === item.track.id
      );
    }
    if (isPlayingThisPlaylistExact) {
      return queueIndex === idx && activeQueue[queueIndex]?.id === item.track.id;
    }
    return false;
  };

  const handlePlayRow = (item: PlaylistItemDto, index: number) => {
    if (isRowCurrent(item, index)) {
      togglePlay();
      return;
    }
    playTrack(item.track, {
      playlist: tracks,
      playlistItemIds: itemKeys,
      context: { type: 'playlist', playlistId },
      targetIndex: index,
    });
  };

  const handlePlayAll = () => {
    if (tracks.length === 0) return;
    playTrack(tracks[0], {
      playlist: tracks,
      playlistItemIds: itemKeys,
      context: { type: 'playlist', playlistId },
      targetIndex: 0,
      shuffle: false,
    });
  };

  const handleShufflePlay = () => {
    if (tracks.length === 0) return;
    const randomIndex = Math.floor(Math.random() * tracks.length);
    playTrack(tracks[randomIndex], {
      playlist: tracks,
      playlistItemIds: itemKeys,
      context: { type: 'playlist', playlistId },
      targetIndex: randomIndex,
      shuffle: true,
    });
  };

  const handleAddToQueue = (item: PlaylistItemDto) => {
    addToQueue(item.track);
    toast.success('재생목록에 추가했습니다.');
  };

  if (isLoading) {
    return (
      <div className="flex flex-col gap-6 animate-fade-in">
        <div className="flex items-center gap-2">
          <Skeleton className="h-8 w-24 rounded-lg" />
        </div>
        <div className="rounded-2xl bg-[#0f1012] border border-white/[0.08] p-6 flex flex-col sm:flex-row gap-6">
          <Skeleton className="w-36 h-36 rounded-2xl shrink-0" />
          <div className="flex-1 space-y-3">
            <Skeleton className="h-7 w-48 rounded-lg" />
            <Skeleton className="h-4 w-72 rounded-lg" />
            <Skeleton className="h-9 w-40 rounded-lg" />
          </div>
        </div>
        <div className="rounded-2xl bg-[#0f1012] border border-white/[0.08] p-4 space-y-3">
          {Array.from({ length: 5 }).map((_, idx) => (
            <Skeleton key={idx} className="h-12 w-full rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  if (isError || !playlist) {
    return (
      <div className="flex flex-col gap-4 animate-fade-in">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-400 hover:text-white transition-colors cursor-pointer w-fit"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>홈으로 돌아가기</span>
        </button>
        <EmptyState
          title="플레이리스트를 찾을 수 없습니다"
          description="삭제되었거나 접근할 수 없는 플레이리스트입니다."
          actionLabel="홈으로 이동"
          onAction={onBack}
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6 animate-fade-in">
      {/* Back navigation */}
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-neutral-400 hover:text-white hover:bg-white/[0.05] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>홈으로 돌아가기</span>
        </button>
      </div>

      {/* Playlist Hero Header */}
      <section className="rounded-2xl bg-[#0f1012] border border-white/[0.08] p-5 sm:p-6 flex flex-col sm:flex-row gap-5 sm:gap-6 items-start">
        <PlaylistCoverArt
          seed={playlist.id}
          artworkUrls={playlist.coverArtworkUrls}
          alt={playlist.name}
          size="lg"
        />

        <div className="flex-1 min-w-0 w-full sm:min-h-40 flex flex-col justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-[#5e6ad2]/15 border border-[#5e6ad2]/30 text-[11px] font-medium text-[#8590ea] mb-2">
              <ListMusic className="w-3 h-3" />
              <span>플레이리스트</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-white break-words">
              {playlist.name}
            </h1>
            <p
              className="text-xs sm:text-sm text-neutral-400 mt-1 leading-relaxed break-words min-h-[1.375rem]"
              aria-hidden={!playlist.description}
            >
              {playlist.description || '\u00A0'}
            </p>
          </div>

          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-3 text-xs text-neutral-400">
              <span className="inline-flex items-center gap-1.5">
                <Music className="w-3.5 h-3.5 text-[#8590ea]" />
                <span>
                  총{' '}
                  <strong className="font-semibold text-neutral-200">
                    {playlist.trackCount}곡
                  </strong>
                </span>
              </span>
              <span className="h-3 w-px bg-white/[0.12]" aria-hidden="true" />
              <span className="inline-flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-neutral-500" />
                <span className="tabular-nums">
                  {formatTotalDuration(playlist.totalDurationMs)}
                </span>
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={handlePlayAll}
                disabled={tracks.length === 0}
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>전체 재생</span>
              </Button>

              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={handleShufflePlay}
                disabled={tracks.length === 0}
              >
                <Shuffle className="w-3.5 h-3.5" />
                <span>셔플 재생</span>
              </Button>

              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setIsAddTracksModalOpen(true)}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>곡 추가</span>
              </Button>

              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setIsEditModalOpen(true)}
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>수정</span>
              </Button>

              <Button
                type="button"
                variant="danger"
                size="sm"
                onClick={() => setIsDeleteDialogOpen(true)}
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>삭제</span>
              </Button>
            </div>
          </div>
        </div>
      </section>

      {/* Track List */}
      <section className="rounded-2xl bg-[#0f1012] border border-white/[0.08] overflow-hidden">
        {items.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title="플레이리스트가 비어 있습니다"
              description="보관함에서 원하는 곡을 추가해 나만의 재생 순서를 만들어 보세요."
              actionLabel="보관함에서 곡 추가"
              onAction={() => setIsAddTracksModalOpen(true)}
            />
          </div>
        ) : (
          <div ref={containerRef} className="relative">
            {items.map((item, idx) => (
              <PlaylistTrackRow
                key={item.itemId}
                item={item}
                index={idx}
                isCurrent={isRowCurrent(item, idx)}
                isPlaying={isPlaying}
                isDragging={draggingIndex === idx}
                dropTarget={dropTarget}
                registerRef={registerItemRef(item.itemId)}
                onPlay={handlePlayRow}
                onAddToQueue={handleAddToQueue}
                onRemove={(target) => removeTrackMutation.mutate(target.itemId)}
                onDragStart={handleDragStart}
                onDragOver={handleDragOver}
                onDrop={handleDrop}
                onDragEnd={handleDragEnd}
                onTouchStart={handleTouchStart}
                onTouchMove={handleTouchMove}
                onTouchEnd={handleTouchEnd}
              />
            ))}
          </div>
        )}
      </section>

      {/* Edit Playlist Modal */}
      <PlaylistFormModal
        isOpen={isEditModalOpen}
        onClose={() => setIsEditModalOpen(false)}
        mode="edit"
        initialName={playlist.name}
        initialDescription={playlist.description}
        isSubmitting={updateMutation.isPending}
        onSubmit={async (values) => {
          await updateMutation.mutateAsync(values);
        }}
      />

      {/* Add Tracks from Library Modal */}
      <AddTracksFromLibraryModal
        isOpen={isAddTracksModalOpen}
        onClose={() => setIsAddTracksModalOpen(false)}
        playlistId={playlist.id}
        playlistName={playlist.name}
      />

      {/* Delete Confirmation Dialog */}
      <ConfirmDialog
        isOpen={isDeleteDialogOpen}
        onClose={() => setIsDeleteDialogOpen(false)}
        onConfirm={() => deleteMutation.mutate()}
        title="플레이리스트 삭제"
        message={`'${playlist.name}' 플레이리스트를 삭제하시겠습니까? 보관함의 원본 음원 파일은 삭제되지 않습니다.`}
        confirmLabel="삭제"
        isLoading={deleteMutation.isPending}
      />
    </div>
  );
};
