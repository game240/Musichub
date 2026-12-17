import React, { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Modal } from './Modal';
import { LyricsAutoFetchButton } from './LyricsAutoFetchButton';
import { LyricsAutoFetchModal } from './LyricsAutoFetchModal';
import { Button } from '../atoms/Button';
import { Input } from '../atoms/Input';
import { Spinner } from '../atoms/Spinner';
import { Combobox } from '../molecules/Combobox';
import { musicApi, type UpdateMusicMetadataDto } from '../../api/musicApi';
import { useTagSyncStore } from '../../stores/tagSyncStore';
import { useDebounce } from '../../utils/useDebounce';
import type { LyricsFetchJobResponse } from '../../types/lyrics';
import type { MusicFileDto } from '../../types/music';

export interface EditMetadataModalProps {
  isOpen: boolean;
  onClose: () => void;
  track: MusicFileDto | null;
  onSuccess: (updatedTrack: MusicFileDto) => void;
}

interface EditMetadataFormProps {
  track: MusicFileDto;
  onClose: () => void;
  onSuccess: (updatedTrack: MusicFileDto) => void;
}

const EditMetadataForm: React.FC<EditMetadataFormProps> = ({ track, onClose, onSuccess }) => {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState(track.title || '');
  const [artist, setArtist] = useState(track.artist || '');
  const [album, setAlbum] = useState(track.album || '');
  const [year, setYear] = useState(track.year != null ? track.year.toString() : '');
  const [genre, setGenre] = useState(track.genre || '');
  const [trackNumber, setTrackNumber] = useState(
    track.trackNumber != null ? track.trackNumber.toString() : '',
  );
  const [lyricsOverride, setLyricsOverride] = useState<string | null>(null);
  const [isAutoFetchOpen, setIsAutoFetchOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const handleLyricsCompleted = (event: Event) => {
      const detail = (event as CustomEvent<LyricsFetchJobResponse>).detail;
      if (detail?.musicFileId === track.id && detail.autoApplied && detail.previewLyrics != null) {
        setLyricsOverride(detail.previewLyrics);
      }
    };
    window.addEventListener('musichub:lyrics-job-completed', handleLyricsCompleted);
    return () => {
      window.removeEventListener('musichub:lyrics-job-completed', handleLyricsCompleted);
    };
  }, [track.id]);

  const needsLyricsFetch = track.lyrics == null;
  const { data: detailTrack, isLoading: isLyricsLoading } = useQuery({
    queryKey: ['music-file', track.id],
    queryFn: () => musicApi.getMusicFile(track.id),
    enabled: needsLyricsFetch,
    staleTime: 60 * 1000,
  });

  const effectiveLyrics =
    lyricsOverride !== null ? lyricsOverride : (detailTrack?.lyrics ?? track.lyrics ?? '');

  const debouncedArtist = useDebounce(artist.trim(), 250);

  const { data: suggestions } = useQuery({
    queryKey: ['metadata-suggestions', debouncedArtist],
    queryFn: () => musicApi.getMetadataSuggestions(debouncedArtist),
    staleTime: 60 * 1000,
  });

  const artistOptions = suggestions?.artists || [];
  const albumOptions = suggestions?.albums || [];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsSaving(true);

    try {
      const parsedYear = year.trim() ? parseInt(year.trim(), 10) : null;
      const parsedTrackNumber = trackNumber.trim() ? parseInt(trackNumber.trim(), 10) : null;
      const hasResolvedLyrics = lyricsOverride !== null || !needsLyricsFetch || detailTrack != null;

      const payload: UpdateMusicMetadataDto = {
        title: title.trim(),
        artist: artist.trim(),
        album: album.trim(),
        year: isNaN(parsedYear as number) ? null : parsedYear,
        genre: genre.trim(),
        trackNumber: isNaN(parsedTrackNumber as number) ? null : parsedTrackNumber,
        ...(hasResolvedLyrics ? { lyrics: effectiveLyrics.trim() } : {}),
      };

      const updated = await musicApi.updateMetadata(track.id, payload);
      queryClient.setQueryData(['music-file', updated.id], updated);
      queryClient.invalidateQueries({ queryKey: ['metadata-suggestions'] });
      // 우측 하단 백그라운드 R2 태그 동기화 위젯에 태스크 등록
      useTagSyncStore.getState().startSync(track.id, payload.title || track.fileName);
      onSuccess(updated);
      onClose();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : '메타데이터 수정에 실패했습니다.';
      setError(message);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <>
      <form onSubmit={handleSubmit} className="space-y-4">
        {error ? (
          <div className="p-3 bg-red-500/10 border border-red-500/20 rounded-lg text-xs text-red-400">
            {error}
          </div>
        ) : null}

        {/* Title */}
        <div>
          <label className="block text-xs font-medium text-neutral-300 mb-1.5">곡 제목</label>
          <Input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="제목을 입력하세요"
            disabled={isSaving}
          />
        </div>

        {/* Artist & Album */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-neutral-300 mb-1.5">아티스트</label>
            <Combobox
              value={artist}
              onChange={(val) => setArtist(val)}
              options={artistOptions}
              placeholder="아티스트"
              disabled={isSaving}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-neutral-300 mb-1.5">앨범</label>
            <Combobox
              value={album}
              onChange={(val) => setAlbum(val)}
              options={albumOptions}
              placeholder="앨범명"
              disabled={isSaving}
            />
          </div>
        </div>

        {/* Year, Genre, Track Number */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-medium text-neutral-300 mb-1.5">발매년도</label>
            <Input
              type="number"
              value={year}
              onChange={(e) => setYear(e.target.value)}
              placeholder="예: 2024"
              min={1900}
              max={2100}
              disabled={isSaving}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-neutral-300 mb-1.5">장르</label>
            <Input
              value={genre}
              onChange={(e) => setGenre(e.target.value)}
              placeholder="예: Pop, Rock"
              disabled={isSaving}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-neutral-300 mb-1.5">트랙 번호</label>
            <Input
              type="number"
              value={trackNumber}
              onChange={(e) => setTrackNumber(e.target.value)}
              placeholder="트랙 #"
              min={1}
              max={999}
              disabled={isSaving}
            />
          </div>
        </div>

        {/* Lyrics */}
        <div>
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <label className="block text-xs font-medium text-neutral-300">가사</label>
            <LyricsAutoFetchButton
              trackId={track.id}
              onOpenFetchModal={() => setIsAutoFetchOpen(true)}
              size="sm"
            />
          </div>
          <textarea
            value={effectiveLyrics}
            onChange={(e) => setLyricsOverride(e.target.value)}
            placeholder={
              needsLyricsFetch && isLyricsLoading ? '가사 불러오는 중...' : '가사를 입력하세요'
            }
            rows={4}
            disabled={isSaving || (needsLyricsFetch && isLyricsLoading)}
            className="w-full bg-[#0f1011] border border-white/8 rounded-lg px-3 py-2 text-sm text-neutral-100 placeholder:text-neutral-500 focus:outline-none focus:border-[#5e6ad2] focus:ring-1 focus:ring-[#5e6ad2] transition-all duration-150 resize-y disabled:opacity-60"
          />
        </div>

        {/* Actions */}
        <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/8">
          <Button type="button" variant="ghost" onClick={onClose} disabled={isSaving}>
            취소
          </Button>
          <Button type="submit" variant="primary" disabled={isSaving}>
            {isSaving ? (
              <span className="flex items-center gap-1.5">
                <Spinner size="sm" /> 저장 중...
              </span>
            ) : (
              '저장'
            )}
          </Button>
        </div>
      </form>

      <LyricsAutoFetchModal
        isOpen={isAutoFetchOpen}
        onClose={() => setIsAutoFetchOpen(false)}
        track={{
          ...track,
          title: title.trim() || track.title,
          artist: artist.trim() || track.artist,
          lyrics: effectiveLyrics,
        }}
      />
    </>
  );
};

export const EditMetadataModal: React.FC<EditMetadataModalProps> = ({
  isOpen,
  onClose,
  track,
  onSuccess,
}) => {
  if (!track || !isOpen) {
    return null;
  }

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="곡 메타데이터 수정" maxWidth="lg">
      <EditMetadataForm key={track.id} track={track} onClose={onClose} onSuccess={onSuccess} />
    </Modal>
  );
};
