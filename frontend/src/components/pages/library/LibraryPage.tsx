import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { UploadCloud, RefreshCw } from 'lucide-react';
import { musicApi } from '../../../api/musicApi';
import type { MusicFileDto } from '../../../types/music';
import { usePlayerStore } from '../../../stores/playerStore';
import { useAuthStore } from '../../../stores/authStore';
import { SearchInput } from '../../molecules/SearchInput';
import { InfiniteScrollStatus } from '../../molecules/InfiniteScrollStatus';
import { Button } from '../../atoms/Button';
import { Tooltip } from '../../atoms/Tooltip';
import { useInfiniteMusicFiles } from '../../../utils/useInfiniteMusicFiles';
import { TrackTable } from './track/TrackTable';
import { TrackTableSkeleton } from './track/TrackTableSkeleton';
import { UploadModal } from './upload/UploadModal';
import { EditMetadataModal } from '../../organisms/EditMetadataModal';
import { AudioEditorModal } from './editor/AudioEditorModal';
import { BatchActionBar } from './track/BatchActionBar';
import { BatchEditMetadataModal } from '../../organisms/BatchEditMetadataModal';
import { ConfirmDialog } from '../../organisms/ConfirmDialog';
import { AddToPlaylistModal } from '../playlists/AddToPlaylistModal';
import { triggerBrowserDownload } from '../../../utils/downloadFile';
import { downloadTracksBatch } from '../../../utils/downloadBatch';
import { toast } from '../../../stores/toastStore';

export const LibraryPage: React.FC = () => {
  const queryClient = useQueryClient();
  const {
    currentTrack,
    isPlaying,
    playTrack,
    unlockAudio,
    replaceQueueKeepingCurrent,
    pause,
    addToQueue,
    addTracksToQueue,
    updateTrackInfo,
  } = usePlayerStore();
  const { updateStorageUsage } = useAuthStore();

  const [searchQuery, setSearchQuery] = useState('');
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [editingTrack, setEditingTrack] = useState<MusicFileDto | null>(null);
  const [audioEditingTrack, setAudioEditingTrack] = useState<MusicFileDto | null>(null);
  const [trackToDelete, setTrackToDelete] = useState<MusicFileDto | null>(null);
  const [downloadingTrackId, setDownloadingTrackId] = useState<number | null>(null);

  // Batch selection states
  const [selectedTrackIds, setSelectedTrackIds] = useState<Set<number>>(new Set());
  const isSelectionMode = selectedTrackIds.size > 0;
  const lastSelectedTrackIndexRef = useRef<number | null>(null);

  // Batch action states (Phase 2 & Phase 3)
  const [isBatchDownloading, setIsBatchDownloading] = useState(false);
  const [batchDownloadProgress, setBatchDownloadProgress] = useState<string | null>(null);
  const [isBatchDeleteModalOpen, setIsBatchDeleteModalOpen] = useState(false);
  const [isBatchDeleting, setIsBatchDeleting] = useState(false);
  const [isBatchEditModalOpen, setIsBatchEditModalOpen] = useState(false);
  const [tracksForPlaylistModal, setTracksForPlaylistModal] = useState<MusicFileDto[] | null>(null);
  const [preparingShuffleForSearch, setPreparingShuffleForSearch] = useState<string | null>(null);
  const playbackRequestSeqRef = useRef(0);

  // Fetch track list incrementally (infinite scroll)
  const {
    tracks,
    totalTrackCount,
    normalizedSearch,
    isLoading,
    isRefetching,
    refetch,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
    ensureAllTracks,
    loadMoreRef,
  } = useInfiniteMusicFiles({ searchQuery });

  const filteredTracks = tracks;
  const isPreparingShufflePlay = preparingShuffleForSearch === normalizedSearch;

  useEffect(() => {
    lastSelectedTrackIndexRef.current = null;
    playbackRequestSeqRef.current += 1;
  }, [normalizedSearch]);

  // Multi-select helpers
  const clearSelection = useCallback(() => {
    setSelectedTrackIds(new Set());
    lastSelectedTrackIndexRef.current = null;
  }, []);

  const toggleSelectTrack = useCallback(
    (track: MusicFileDto, event?: React.MouseEvent) => {
      const currentIndex = filteredTracks.findIndex((t) => t.id === track.id);
      if (currentIndex === -1) return;

      setSelectedTrackIds((prev) => {
        const next = new Set(prev);

        // Range selection with Shift key
        if (
          event?.shiftKey &&
          lastSelectedTrackIndexRef.current !== null &&
          lastSelectedTrackIndexRef.current !== currentIndex
        ) {
          const start = Math.min(lastSelectedTrackIndexRef.current, currentIndex);
          const end = Math.max(lastSelectedTrackIndexRef.current, currentIndex);
          for (let i = start; i <= end; i++) {
            next.add(filteredTracks[i].id);
          }
        } else {
          // Toggle individual track
          if (next.has(track.id)) {
            next.delete(track.id);
          } else {
            next.add(track.id);
          }
        }

        lastSelectedTrackIndexRef.current = currentIndex;

        return next;
      });
    },
    [filteredTracks],
  );

  const toggleSelectAll = useCallback(() => {
    if (filteredTracks.length === 0) return;

    const isAllSelected = filteredTracks.every((t) => selectedTrackIds.has(t.id));
    if (isAllSelected) {
      setSelectedTrackIds(new Set());
    } else {
      setSelectedTrackIds(new Set(filteredTracks.map((t) => t.id)));
    }
  }, [filteredTracks, selectedTrackIds]);

  // Keyboard shortcut handlers (Escape to clear, Ctrl/Cmd+A to select all)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Ignore if focus is in an input or textarea
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

      if (e.key === 'Escape' && isSelectionMode) {
        clearSelection();
      } else if (!isInput && (e.ctrlKey || e.metaKey) && (e.key === 'a' || e.key === 'A')) {
        if (filteredTracks.length > 0) {
          e.preventDefault();
          setSelectedTrackIds(new Set(filteredTracks.map((t) => t.id)));
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isSelectionMode, clearSelection, filteredTracks]);

  // Delete mutation
  const deleteMutation = useMutation({
    mutationFn: (id: number) => musicApi.deleteMusicFile(id),
    onSuccess: (_, deletedId) => {
      const deletedTrack = tracks.find((t) => t.id === deletedId);
      if (deletedTrack) {
        updateStorageUsage(-deletedTrack.fileSize);
      }
      queryClient.invalidateQueries({ queryKey: ['music-files'] });
      queryClient.invalidateQueries({ queryKey: ['recently-played'] });
      queryClient.invalidateQueries({ queryKey: ['playlists'] });
      queryClient.invalidateQueries({ queryKey: ['playlist'] });
      setTrackToDelete(null);
    },
  });

  const expandQueueInBackground = (requestSeq: number, expectedTrackId: number) => {
    if (!hasNextPage) {
      return;
    }

    void ensureAllTracks()
      .then((allTracks) => {
        if (requestSeq !== playbackRequestSeqRef.current) {
          return;
        }
        replaceQueueKeepingCurrent(allTracks, expectedTrackId);
      })
      .catch((err) => {
        console.warn('Failed to load full library queue:', err);
      });
  };

  const handlePlay = (track: MusicFileDto) => {
    const requestSeq = ++playbackRequestSeqRef.current;
    setPreparingShuffleForSearch(null);
    void playTrack(track, filteredTracks);
    expandQueueInBackground(requestSeq, track.id);
  };

  const handlePlayAll = () => {
    if (filteredTracks.length === 0) return;
    const firstTrack = filteredTracks[0];
    const requestSeq = ++playbackRequestSeqRef.current;
    setPreparingShuffleForSearch(null);
    void playTrack(firstTrack, {
      playlist: filteredTracks,
      targetIndex: 0,
      shuffle: false,
    });
    expandQueueInBackground(requestSeq, firstTrack.id);
  };

  const handleShufflePlay = async () => {
    if (filteredTracks.length === 0 || isPreparingShufflePlay) return;
    const requestSeq = ++playbackRequestSeqRef.current;

    if (!hasNextPage) {
      const randomIndex = Math.floor(Math.random() * filteredTracks.length);
      void playTrack(filteredTracks[randomIndex], {
        playlist: filteredTracks,
        targetIndex: randomIndex,
        shuffle: true,
      });
      return;
    }

    unlockAudio();
    setPreparingShuffleForSearch(normalizedSearch);
    try {
      const allTracks = await ensureAllTracks();
      if (requestSeq !== playbackRequestSeqRef.current || allTracks.length === 0) {
        return;
      }
      const randomIndex = Math.floor(Math.random() * allTracks.length);
      void playTrack(allTracks[randomIndex], {
        playlist: allTracks,
        targetIndex: randomIndex,
        shuffle: true,
      });
    } catch (err) {
      console.error('Failed to prepare full shuffle playback:', err);
      toast.error('전체 음원 목록을 불러오지 못했습니다.');
    } finally {
      if (requestSeq === playbackRequestSeqRef.current) {
        setPreparingShuffleForSearch(null);
      }
    }
  };

  const handleUploadSuccess = () => {
    queryClient.invalidateQueries({ queryKey: ['music-files'] });
    queryClient.invalidateQueries({ queryKey: ['recently-played'] });
  };

  const handleEditSuccess = (updatedTrack: MusicFileDto) => {
    queryClient.invalidateQueries({ queryKey: ['music-files'] });
    queryClient.invalidateQueries({ queryKey: ['recently-played'] });
    queryClient.invalidateQueries({ queryKey: ['playlists'] });
    queryClient.invalidateQueries({ queryKey: ['playlist'] });
    updateTrackInfo(updatedTrack);
  };

  const handleOpenAudioEditor = (track: MusicFileDto) => {
    pause();
    setAudioEditingTrack(track);
  };

  const handleDeleteConfirm = () => {
    if (trackToDelete) {
      deleteMutation.mutate(trackToDelete.id);
    }
  };

  const handleDownload = async (track: MusicFileDto) => {
    try {
      setDownloadingTrackId(track.id);
      const { downloadUrl, fileName } = await musicApi.getDownloadUrl(track.id);
      triggerBrowserDownload(downloadUrl, fileName);
    } catch (err) {
      console.error('Failed to download track:', err);
    } finally {
      setDownloadingTrackId(null);
    }
  };

  // Selected tracks memo for batch operations
  const selectedTracks = useMemo(() => {
    return tracks.filter((t) => selectedTrackIds.has(t.id));
  }, [tracks, selectedTrackIds]);

  // Batch action handlers (Phase 2)
  const handleBatchDownload = async () => {
    if (selectedTracks.length === 0 || isBatchDownloading) return;
    setIsBatchDownloading(true);
    setBatchDownloadProgress(`1/${selectedTracks.length}`);
    try {
      const result = await downloadTracksBatch(selectedTracks, (done, total) => {
        setBatchDownloadProgress(`${done}/${total}`);
      });
      if (result.isZip) {
        toast.success(`${selectedTracks.length}곡을 ZIP 압축 파일로 다운로드합니다.`);
      } else {
        toast.success(`음원 다운로드가 시작되었습니다.`);
      }
    } catch (err) {
      console.error('Batch download failed:', err);
      toast.error('일괄 다운로드 중 오류가 발생했습니다.');
    } finally {
      setIsBatchDownloading(false);
      setBatchDownloadProgress(null);
    }
  };

  const handleAddToQueue = (track: MusicFileDto) => {
    addToQueue(track);
    toast.success('재생목록에 추가했습니다.');
  };

  const handleBatchAddToQueue = () => {
    if (selectedTracks.length === 0) return;
    const { addedCount } = addTracksToQueue(selectedTracks);
    clearSelection();

    if (addedCount > 0) {
      toast.success(`${addedCount}곡을 재생목록에 추가했습니다.`);
    }
  };

  const handleBatchDeleteConfirm = async () => {
    if (selectedTracks.length === 0 || isBatchDeleting) return;
    setIsBatchDeleting(true);
    try {
      await Promise.allSettled(selectedTracks.map((t) => musicApi.deleteMusicFile(t.id)));
      const deletedBytes = selectedTracks.reduce((sum, t) => sum + t.fileSize, 0);
      updateStorageUsage(-deletedBytes);
      queryClient.invalidateQueries({ queryKey: ['music-files'] });
      queryClient.invalidateQueries({ queryKey: ['recently-played'] });
      queryClient.invalidateQueries({ queryKey: ['playlists'] });
      queryClient.invalidateQueries({ queryKey: ['playlist'] });
      clearSelection();
      setIsBatchDeleteModalOpen(false);
    } catch (err) {
      console.error('Batch delete failed:', err);
    } finally {
      setIsBatchDeleting(false);
    }
  };

  return (
    <div className="flex flex-col gap-5 animate-fade-in">
      {/* Action Toolbar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-1">
          <SearchInput
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="곡 제목, 아티스트, 앨범 검색..."
            className="flex-1 max-w-full sm:max-w-md"
          />
          <Tooltip content="새로고침" side="bottom">
            <button
              type="button"
              onClick={() => {
                refetch();
              }}
              className={`p-2 text-neutral-400 hover:text-white rounded-lg hover:bg-white/[0.05] transition-colors cursor-pointer shrink-0 ${
                isRefetching && !isFetchingNextPage ? 'animate-spin' : ''
              }`}
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </Tooltip>
        </div>

        <div className="flex items-center gap-2 justify-end shrink-0 flex-wrap">
          {/* Action Button: Upload */}
          <Button
            variant="primary"
            onClick={() => setIsUploadModalOpen(true)}
            className="flex items-center justify-center gap-2 shadow-lg shadow-[#5e6ad2]/20"
          >
            <UploadCloud className="w-4 h-4" />
            <span>음원 업로드</span>
          </Button>
        </div>
      </div>

      {/* Tracks Table */}
      {isLoading ? (
        <TrackTableSkeleton rowCount={8} />
      ) : (
        <TrackTable
          tracks={filteredTracks}
          totalCount={totalTrackCount}
          currentTrackId={currentTrack?.id}
          isPlaying={isPlaying}
          isShuffleLoading={isPreparingShufflePlay}
          downloadingTrackId={downloadingTrackId}
          selectedTrackIds={selectedTrackIds}
          isSelectionMode={isSelectionMode}
          onPlay={handlePlay}
          onPlayAll={handlePlayAll}
          onShufflePlay={handleShufflePlay}
          onAddToQueue={handleAddToQueue}
          onAddToPlaylist={(track) => setTracksForPlaylistModal([track])}
          onEdit={setEditingTrack}
          onEditAudio={handleOpenAudioEditor}
          onDelete={setTrackToDelete}
          onDownload={handleDownload}
          onUploadClick={() => {
            setIsUploadModalOpen(true);
          }}
          onToggleSelect={toggleSelectTrack}
          onToggleSelectAll={toggleSelectAll}
          isFiltered={normalizedSearch.length > 0}
          footer={
            <InfiniteScrollStatus
              hasMore={hasNextPage}
              isLoading={isFetchingNextPage}
              isError={isFetchNextPageError}
              onRetry={() => fetchNextPage()}
              loadingLabel="음원을 더 불러오는 중..."
              errorLabel="음원을 더 불러오지 못했습니다."
              idleLabel={`스크롤하면 다음 음원을 불러옵니다 (${tracks.length} / ${totalTrackCount})`}
            />
          }
        />
      )}

      {!isLoading && hasNextPage ? (
        <div ref={loadMoreRef} className="h-1 w-full" aria-hidden="true" />
      ) : null}

      {/* Floating Batch Action Bar */}
      <BatchActionBar
        isOpen={selectedTrackIds.size > 0}
        selectedCount={selectedTrackIds.size}
        isDownloading={isBatchDownloading}
        downloadProgressText={batchDownloadProgress}
        onDownload={handleBatchDownload}
        onAddToQueue={handleBatchAddToQueue}
        onAddToPlaylist={() => {
          if (selectedTracks.length > 0) {
            setTracksForPlaylistModal(selectedTracks);
          }
        }}
        onEditMetadata={() => {
          setIsBatchEditModalOpen(true);
        }}
        onDelete={() => {
          setIsBatchDeleteModalOpen(true);
        }}
        onClearSelection={clearSelection}
      />

      {/* Batch Edit Metadata Modal */}
      <BatchEditMetadataModal
        isOpen={isBatchEditModalOpen}
        onClose={() => {
          setIsBatchEditModalOpen(false);
        }}
        tracks={selectedTracks}
        onSuccess={() => {
          queryClient.invalidateQueries({ queryKey: ['music-files'] });
          queryClient.invalidateQueries({ queryKey: ['recently-played'] });
          clearSelection();
        }}
      />

      {/* Upload Modal */}
      <UploadModal
        isOpen={isUploadModalOpen}
        onClose={() => {
          setIsUploadModalOpen(false);
        }}
        onSuccess={handleUploadSuccess}
      />

      {/* Edit Metadata Modal */}
      <EditMetadataModal
        isOpen={editingTrack !== null}
        onClose={() => {
          setEditingTrack(null);
        }}
        track={editingTrack}
        onSuccess={handleEditSuccess}
      />

      {/* Audio Editor Modal */}
      <AudioEditorModal
        isOpen={audioEditingTrack !== null}
        onClose={() => {
          setAudioEditingTrack(null);
        }}
        track={audioEditingTrack}
      />

      {/* Single Delete Confirmation Dialog */}
      <ConfirmDialog
        isOpen={trackToDelete !== null}
        onClose={() => {
          setTrackToDelete(null);
        }}
        onConfirm={handleDeleteConfirm}
        title="음원 삭제"
        message={`"${
          trackToDelete?.title || trackToDelete?.fileName || '선택한 곡'
        }" 음원을 보관함에서 삭제하시겠습니까? 클라우드 저장소에서도 즉시 영구 삭제되며 복구할 수 없습니다.`}
        confirmLabel="삭제하기"
        isLoading={deleteMutation.isPending}
      />

      {/* Add to Playlist Modal */}
      <AddToPlaylistModal
        isOpen={tracksForPlaylistModal !== null}
        onClose={() => {
          setTracksForPlaylistModal(null);
          if (isSelectionMode) {
            clearSelection();
          }
        }}
        tracks={tracksForPlaylistModal ?? []}
      />

      {/* Batch Delete Confirmation Dialog */}
      <ConfirmDialog
        isOpen={isBatchDeleteModalOpen}
        onClose={() => {
          setIsBatchDeleteModalOpen(false);
        }}
        onConfirm={handleBatchDeleteConfirm}
        title="음원 일괄 삭제"
        message={`선택한 ${selectedTracks.length}개의 음원을 보관함에서 영구 삭제하시겠습니까? 클라우드 저장소에서도 즉시 영구 삭제되며 복구할 수 없습니다.`}
        confirmLabel="일괄 삭제하기"
        isLoading={isBatchDeleting}
      />
    </div>
  );
};
