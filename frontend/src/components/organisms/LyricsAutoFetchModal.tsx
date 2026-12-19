import React, { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AxiosError } from 'axios';
import { ArrowLeftRight, AudioLines, Check, Clock, Search, Sparkles } from 'lucide-react';
import { lyricsApi } from '../../api/lyricsApi';
import { useTagSyncStore } from '../../stores/tagSyncStore';
import type { LyricsFetchStrategy } from '../../types/lyrics';
import type { MusicFileDto } from '../../types/music';
import {
  formatCountdown,
  LYRICS_QUOTA_QUERY_KEY,
  useLyricsQuota,
} from '../../utils/useLyricsQuota';
import { Button } from '../atoms/Button';
import { Input } from '../atoms/Input';
import { Spinner } from '../atoms/Spinner';
import { Tooltip } from '../atoms/Tooltip';
import { LyricsQuotaInfo } from './LyricsQuotaInfo';
import { Modal } from './Modal';

export interface LyricsAutoFetchModalProps {
  isOpen: boolean;
  onClose: () => void;
  track: MusicFileDto | null;
}

interface LyricsAutoFetchFormProps {
  track: MusicFileDto;
  onClose: () => void;
}

const LyricsAutoFetchForm: React.FC<LyricsAutoFetchFormProps> = ({ track, onClose }) => {
  const queryClient = useQueryClient();
  const { quota, remainingSeconds, isExhausted, refetchQuota } = useLyricsQuota(true);
  const startLyricsAutoFetchSync = useTagSyncStore((state) => state.startLyricsAutoFetchSync);
  const openLyricsProgressModal = useTagSyncStore((state) => state.openLyricsProgressModal);

  const [title, setTitle] = useState(
    track.title?.trim() || track.fileName.replace(/\.[^/.]+$/, ''),
  );
  const [artist, setArtist] = useState(track.artist?.trim() || '');
  const [strategy, setStrategy] = useState<LyricsFetchStrategy>('AUTO');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hasExistingLyrics = Boolean(track.lyrics && track.lyrics.trim().length > 0);

  const handleSwapMetadata = () => {
    const prevTitle = title;
    setTitle(artist);
    setArtist(prevTitle);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if ((strategy === 'AUTO' && !title.trim()) || isExhausted) {
      return;
    }

    setError(null);
    setIsSubmitting(true);

    const resolvedTitle =
      title.trim() || track.title?.trim() || track.fileName.replace(/\.[^/.]+$/, '');
    const request = {
      title: resolvedTitle,
      artist: artist.trim() || undefined,
      mode: 'ORIGINAL' as const,
      applyStrategy: 'PREVIEW_ONLY' as const,
      strategy,
    };

    try {
      const job = await lyricsApi.startAutoFetch(track.id, request);
      void queryClient.invalidateQueries({ queryKey: LYRICS_QUOTA_QUERY_KEY });

      startLyricsAutoFetchSync({
        job,
        title: resolvedTitle || track.fileName,
        request,
      });
      onClose();
      openLyricsProgressModal(job.jobId);
    } catch (err: unknown) {
      void refetchQuota();
      if (err instanceof AxiosError) {
        const apiMessage = (err.response?.data as { message?: string } | undefined)?.message;
        setError(apiMessage || '가사 찾기 요청에 실패했습니다.');
      } else {
        setError(err instanceof Error ? err.message : '가사 찾기 요청에 실패했습니다.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error && (
        <div className="p-3 bg-red-500/10 border border-red-500/20 rounded-xl text-xs text-red-300">
          {error}
        </div>
      )}

      {/* Search metadata confirmation with quick swap */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-neutral-300">검색 정보 확인</span>
          <button
            type="button"
            onClick={handleSwapMetadata}
            disabled={isSubmitting}
            className="inline-flex items-center gap-1 text-[11px] text-neutral-400 hover:text-neutral-200 transition-colors cursor-pointer disabled:opacity-50"
          >
            <ArrowLeftRight className="w-3 h-3" />
            제목·아티스트 바꾸기
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label className="block text-[11px] text-neutral-400 mb-1">곡 제목</label>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="곡 제목 입력"
              disabled={isSubmitting}
              required={strategy === 'AUTO'}
            />
          </div>
          <div>
            <label className="block text-[11px] text-neutral-400 mb-1">아티스트</label>
            <Input
              value={artist}
              onChange={(e) => setArtist(e.target.value)}
              placeholder="아티스트 (선택)"
              disabled={isSubmitting}
            />
          </div>
        </div>
      </div>

      {/* Strategy selector */}
      <div className="space-y-1.5">
        <span className="block text-xs font-medium text-neutral-300">찾기 방식</span>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setStrategy('AUTO')}
            disabled={isSubmitting}
            aria-pressed={strategy === 'AUTO'}
            className={`text-left p-2.5 rounded-xl border transition-colors cursor-pointer disabled:opacity-50 ${
              strategy === 'AUTO'
                ? 'border-[#5e6ad2]/50 bg-[#5e6ad2]/12 text-neutral-100'
                : 'border-white/8 bg-white/3 text-neutral-300 hover:bg-white/5'
            }`}
          >
            <div className="flex items-center gap-1.5 text-xs font-medium">
              <Search className="w-3.5 h-3.5 text-[#8590ea] shrink-0" />
              <span>자동 탐색</span>
            </div>
            <p className="text-[11px] text-neutral-400 mt-0.5 leading-snug">
              가사 DB 우선 조회 후 필요 시 AI 분석
            </p>
          </button>

          <button
            type="button"
            onClick={() => setStrategy('AI_AUDIO_ONLY')}
            disabled={isSubmitting}
            aria-pressed={strategy === 'AI_AUDIO_ONLY'}
            className={`text-left p-2.5 rounded-xl border transition-colors cursor-pointer disabled:opacity-50 ${
              strategy === 'AI_AUDIO_ONLY'
                ? 'border-[#5e6ad2]/50 bg-[#5e6ad2]/12 text-neutral-100'
                : 'border-white/8 bg-white/3 text-neutral-300 hover:bg-white/5'
            }`}
          >
            <div className="flex items-center gap-1.5 text-xs font-medium">
              <AudioLines className="w-3.5 h-3.5 text-[#8590ea] shrink-0" />
              <span>AI로만 찾기</span>
            </div>
            <p className="text-[11px] text-neutral-400 mt-0.5 leading-snug">
              DB 검색 없이 음원에서 직접 가사 생성
            </p>
          </button>
        </div>
      </div>

      {/* Compact mode pills */}
      <div className="space-y-1.5">
        <span className="block text-xs font-medium text-neutral-300">가사 형식</span>
        <div className="grid grid-cols-2 gap-2">
          <div className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl border border-[#5e6ad2]/50 bg-[#5e6ad2]/12 text-xs font-medium text-neutral-100">
            <Check className="w-3.5 h-3.5 text-[#8590ea] shrink-0" />
            <span>원문 가사</span>
          </div>

          <Tooltip
            content="원문 가사 저장 후 해석 추가 기능은 준비 중입니다."
            side="top"
            className="z-120"
          >
            <div className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl border border-white/6 bg-white/2 text-xs text-neutral-500 cursor-not-allowed">
              <span>번역 추가</span>
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/5 text-neutral-400">
                준비 중
              </span>
            </div>
          </Tooltip>
        </div>
        <p className="text-[11px] text-neutral-500">
          {hasExistingLyrics
            ? '기존 가사가 있어 완료 후 미리보기를 확인하고 덮어쓸 수 있습니다.'
            : '완료 후 미리보기를 확인하고 가사를 적용할 수 있습니다.'}
        </p>
      </div>

      {/* Footer */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-white/8">
        <LyricsQuotaInfo
          quota={quota}
          remainingSeconds={remainingSeconds}
          isExhausted={isExhausted}
          showLoadingText
        />

        <div className="flex items-center justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose} disabled={isSubmitting}>
            취소
          </Button>
          <Button
            type="submit"
            variant="primary"
            disabled={isSubmitting || (strategy === 'AUTO' && !title.trim()) || isExhausted}
          >
            {isSubmitting ? (
              <span className="flex items-center gap-1.5">
                <Spinner size="sm" /> 시작 중...
              </span>
            ) : isExhausted && quota ? (
              <span className="flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5" />
                제한됨 (0/{quota.limit}, {formatCountdown(remainingSeconds)})
              </span>
            ) : (
              <span className="flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                가사 찾기
              </span>
            )}
          </Button>
        </div>
      </div>
    </form>
  );
};

export const LyricsAutoFetchModal: React.FC<LyricsAutoFetchModalProps> = ({
  isOpen,
  onClose,
  track,
}) => {
  if (!isOpen || !track) {
    return null;
  }

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="가사 자동 찾기" maxWidth="md">
      <LyricsAutoFetchForm key={track.id} track={track} onClose={onClose} />
    </Modal>
  );
};
