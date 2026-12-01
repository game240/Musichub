import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, ListMusic, ArrowRight } from 'lucide-react';
import type { MusicFileDto } from '../../../types/music';
import type { PlaylistSummaryDto } from '../../../types/playlist';
import { playlistApi } from '../../../api/playlistApi';
import { Modal } from '../../organisms/Modal';
import { Button } from '../../atoms/Button';
import { Input } from '../../atoms/Input';
import { Spinner } from '../../atoms/Spinner';
import { toast } from '../../../stores/toastStore';
import { PlaylistCoverArt } from './PlaylistCoverArt';

export interface AddToPlaylistModalProps {
  isOpen: boolean;
  onClose: () => void;
  tracks: MusicFileDto[];
}

interface AddToPlaylistContentProps {
  tracks: MusicFileDto[];
  onClose: () => void;
}

const AddToPlaylistContent: React.FC<AddToPlaylistContentProps> = ({ tracks, onClose }) => {
  const queryClient = useQueryClient();
  const [isCreatingNew, setIsCreatingNew] = useState(false);
  const [newName, setNewName] = useState('');
  const [nameError, setNameError] = useState<string | undefined>(undefined);
  const [pendingPlaylistId, setPendingPlaylistId] = useState<number | null>(null);

  const { data: playlists = [], isLoading } = useQuery({
    queryKey: ['playlists'],
    queryFn: playlistApi.listPlaylists,
  });

  const addMutation = useMutation({
    mutationFn: ({ playlistId, musicFileIds }: { playlistId: number; musicFileIds: number[] }) =>
      playlistApi.addTracks(playlistId, musicFileIds),
    onSuccess: (res, variables) => {
      const target = playlists.find((p) => p.id === variables.playlistId);
      queryClient.invalidateQueries({ queryKey: ['playlists'] });
      queryClient.invalidateQueries({ queryKey: ['playlist', variables.playlistId] });
      toast.success(
        target
          ? `'${target.name}'에 ${res.addedCount}곡을 추가했습니다.`
          : `플레이리스트에 ${res.addedCount}곡을 추가했습니다.`,
      );
      setPendingPlaylistId(null);
      onClose();
    },
    onError: () => {
      setPendingPlaylistId(null);
      toast.error('플레이리스트에 곡을 추가하지 못했습니다.');
    },
  });

  const createAndAddMutation = useMutation({
    mutationFn: ({ name, musicFileIds }: { name: string; musicFileIds: number[] }) =>
      playlistApi.createPlaylist({ name, musicFileIds }),
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ['playlists'] });
      toast.success(`'${created.name}' 플레이리스트를 만들고 ${tracks.length}곡을 추가했습니다.`);
      onClose();
    },
    onError: () => {
      toast.error('새 플레이리스트를 만들지 못했습니다.');
    },
  });

  const handleSelectPlaylist = (playlist: PlaylistSummaryDto) => {
    if (tracks.length === 0 || addMutation.isPending || createAndAddMutation.isPending) return;
    setPendingPlaylistId(playlist.id);
    addMutation.mutate({
      playlistId: playlist.id,
      musicFileIds: tracks.map((t) => t.id),
    });
  };

  const handleCreateAndAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) {
      setNameError('플레이리스트 이름을 입력해 주세요.');
      return;
    }
    if (trimmed.length > 120) {
      setNameError('플레이리스트 이름은 최대 120자까지 입력할 수 있습니다.');
      return;
    }
    setNameError(undefined);
    createAndAddMutation.mutate({
      name: trimmed,
      musicFileIds: tracks.map((t) => t.id),
    });
  };

  const subtitle =
    tracks.length === 1
      ? `'${tracks[0].title || tracks[0].fileName}' 곡을 추가할 플레이리스트를 선택하세요.`
      : `선택한 ${tracks.length}곡을 추가할 플레이리스트를 선택하세요.`;

  return (
    <div className="space-y-4">
      <p className="text-xs text-neutral-400 leading-relaxed">{subtitle}</p>

      {/* Inline quick create */}
      {isCreatingNew ? (
        <form
          onSubmit={handleCreateAndAdd}
          className="p-3 rounded-xl bg-white/[0.03] border border-white/[0.08] space-y-3"
        >
          <Input
            value={newName}
            onChange={(e) => {
              setNewName(e.target.value);
              if (nameError) setNameError(undefined);
            }}
            placeholder="새 플레이리스트 이름"
            maxLength={120}
            error={nameError}
            autoFocus
            disabled={createAndAddMutation.isPending}
          />
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setIsCreatingNew(false)}
              disabled={createAndAddMutation.isPending}
            >
              취소
            </Button>
            <Button
              type="submit"
              size="sm"
              variant="primary"
              isLoading={createAndAddMutation.isPending}
            >
              만들고 추가
            </Button>
          </div>
        </form>
      ) : (
        <button
          type="button"
          onClick={() => setIsCreatingNew(true)}
          className="w-full flex items-center gap-3 p-2.5 rounded-xl border border-dashed border-white/[0.14] bg-white/[0.02] hover:bg-white/[0.06] hover:border-[#5e6ad2]/60 transition-all cursor-pointer text-left group"
        >
          <div className="w-10 h-10 rounded-lg bg-[#5e6ad2]/15 border border-[#5e6ad2]/30 text-[#8590ea] flex items-center justify-center shrink-0">
            <Plus className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium text-neutral-100 group-hover:text-white">
              새 플레이리스트 만들기
            </div>
            <div className="text-[11px] text-neutral-400">
              새로운 플레이리스트를 만들고 바로 담기
            </div>
          </div>
        </button>
      )}

      {/* Existing playlists */}
      <div className="max-h-64 overflow-y-auto space-y-1.5 pr-0.5">
        {isLoading ? (
          <div className="py-8 flex items-center justify-center">
            <Spinner size="md" />
          </div>
        ) : playlists.length === 0 ? (
          <div className="py-8 flex flex-col items-center justify-center text-center text-neutral-500">
            <ListMusic className="w-7 h-7 mb-2 opacity-40" />
            <p className="text-xs">아직 생성된 플레이리스트가 없습니다.</p>
          </div>
        ) : (
          playlists.map((playlist) => {
            const isAddingThis = pendingPlaylistId === playlist.id && addMutation.isPending;
            return (
              <button
                key={playlist.id}
                type="button"
                disabled={addMutation.isPending || createAndAddMutation.isPending}
                onClick={() => handleSelectPlaylist(playlist)}
                className="w-full flex items-center gap-3 p-2 rounded-xl border border-white/[0.06] bg-white/[0.02] hover:bg-white/[0.06] hover:border-white/[0.14] transition-all cursor-pointer text-left disabled:opacity-50 group"
              >
                <PlaylistCoverArt
                  seed={playlist.id}
                  artworkUrls={playlist.coverArtworkUrls}
                  alt={playlist.name}
                  size="xs"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-neutral-100 truncate">
                    {playlist.name}
                  </div>
                  <div className="text-[11px] text-neutral-400">{playlist.trackCount}곡</div>
                </div>
                <div className="shrink-0 text-neutral-500 group-hover:text-neutral-200 transition-colors">
                  {isAddingThis ? <Spinner size="sm" /> : <ArrowRight className="w-4 h-4" />}
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
};

export const AddToPlaylistModal: React.FC<AddToPlaylistModalProps> = ({
  isOpen,
  onClose,
  tracks,
}) => {
  return (
    <Modal isOpen={isOpen} onClose={onClose} title="플레이리스트에 추가" maxWidth="sm">
      {isOpen ? <AddToPlaylistContent tracks={tracks} onClose={onClose} /> : null}
    </Modal>
  );
};
