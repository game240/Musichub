import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Play, Pause, Repeat, Scissors, AlertCircle, RotateCcw } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { Modal } from '../../../organisms/Modal';
import { ConfirmDialog } from '../../../organisms/ConfirmDialog';
import { Button } from '../../../atoms/Button';
import { Input } from '../../../atoms/Input';
import { Spinner } from '../../../atoms/Spinner';
import { TrackArtwork } from '../../../molecules/TrackArtwork';
import { audioEditorApi } from '../../../../api/audioEditorApi';
import type { AudioEditSaveMode } from '../../../../types/audioEditor';
import type { MusicFileDto } from '../../../../types/music';
import { usePlayerStore } from '../../../../stores/playerStore';
import { useTagSyncStore } from '../../../../stores/tagSyncStore';
import { formatBytes } from '../../../../utils/formatBytes';
import { WaveformTrimmer } from './WaveformTrimmer';
import { VolumeControls } from './VolumeControls';
import { useAudioPreview } from './useAudioPreview';
import { extractApiErrorMessage, formatMsToPreciseTime } from './timeFormat';

export interface AudioEditorModalProps {
  isOpen: boolean;
  onClose: () => void;
  track: MusicFileDto | null;
}

interface AudioEditorContentProps {
  track: MusicFileDto;
  isSaving: boolean;
  isOverwriteConfirmOpen: boolean;
  setIsSaving: (saving: boolean) => void;
  onRequestOverwriteConfirm: (confirmAction: () => void) => void;
  onCloseOverwriteConfirm: () => void;
  onClose: () => void;
}

const AudioEditorContent: React.FC<AudioEditorContentProps> = ({
  track,
  isSaving,
  isOverwriteConfirmOpen,
  setIsSaving,
  onRequestOverwriteConfirm,
  onCloseOverwriteConfirm,
  onClose,
}) => {
  const volume = usePlayerStore((s) => s.volume);

  const {
    data: waveform,
    isLoading: isWaveformLoading,
    isError: isWaveformError,
    error: waveformError,
    refetch: refetchWaveform,
  } = useQuery({
    queryKey: ['audio-waveform', track.id, 400],
    queryFn: () => audioEditorApi.getWaveform(track.id, 400),
    staleTime: 1000 * 60 * 5,
    retry: 1,
  });

  const durationMs = waveform?.durationMs ?? track.durationMs ?? 0;

  const [trimStartMs, setTrimStartMs] = useState<number | null>(null);
  const [trimEndMs, setTrimEndMs] = useState<number | null>(null);
  const startMs = Math.max(0, Math.min(durationMs, trimStartMs ?? 0));
  const endMs = Math.max(startMs, Math.min(durationMs, trimEndMs ?? durationMs));

  const [gainDb, setGainDb] = useState(0);
  const [normalize, setNormalize] = useState(false);
  const [fadeInMs, setFadeInMs] = useState(0);
  const [fadeOutMs, setFadeOutMs] = useState(0);
  const [saveMode, setSaveMode] = useState<AudioEditSaveMode>('COPY');
  const [copyTitle, setCopyTitle] = useState(
    `${track.title?.trim() || track.fileName.replace(/\.[^/.]+$/, '')} (편집본)`,
  );
  const [submitError, setSubmitError] = useState<string | null>(null);

  const preview = useAudioPreview({
    previewUrl: waveform?.previewUrl ?? null,
    startMs,
    endMs,
    gainDb,
    fadeInMs,
    fadeOutMs,
    baseVolume: volume,
  });

  const { togglePlay } = preview;
  useEffect(() => {
    if (!waveform || isSaving || isOverwriteConfirmOpen) {
      return;
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' && e.key !== ' ') {
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      void togglePlay();
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [waveform, isSaving, isOverwriteConfirmOpen, togglePlay]);

  const selectionDurationMs = Math.max(0, endMs - startMs);

  const handleRangeChange = (nextStart: number, nextEnd: number) => {
    setTrimStartMs(nextStart);
    setTrimEndMs(nextEnd);
    const nextDuration = Math.max(0, nextEnd - nextStart);
    if (fadeInMs + fadeOutMs > nextDuration) {
      const clampedIn = Math.min(fadeInMs, nextDuration);
      const clampedOut = Math.min(fadeOutMs, Math.max(0, nextDuration - clampedIn));
      setFadeInMs(clampedIn);
      setFadeOutMs(clampedOut);
    }
  };

  const handleFadeInChange = (nextFadeIn: number) => {
    const maxAllowed = Math.max(0, selectionDurationMs - fadeOutMs);
    setFadeInMs(Math.min(nextFadeIn, maxAllowed));
  };

  const handleFadeOutChange = (nextFadeOut: number) => {
    const maxAllowed = Math.max(0, selectionDurationMs - fadeInMs);
    setFadeOutMs(Math.min(nextFadeOut, maxAllowed));
  };

  const handleResetAll = () => {
    setTrimStartMs(0);
    setTrimEndMs(durationMs);
    setGainDb(0);
    setNormalize(false);
    setFadeInMs(0);
    setFadeOutMs(0);
    setSubmitError(null);
    preview.seekToMs(0);
  };

  const isTrimmed = durationMs > 0 && (startMs > 20 || endMs < durationMs - 50);
  const isAudioAdjusted = Math.abs(gainDb) > 0.05 || normalize || fadeInMs > 0 || fadeOutMs > 0;
  const hasAnyChange = isTrimmed || isAudioAdjusted;

  const isSyncingTags = track.tagSyncStatus === 'SYNCING';

  const executeSave = async () => {
    preview.pause();
    setSubmitError(null);
    setIsSaving(true);

    const requestPayload = {
      startMs: Math.round(startMs),
      endMs: Math.round(endMs),
      gainDb,
      normalize,
      fadeInMs: Math.round(fadeInMs),
      fadeOutMs: Math.round(fadeOutMs),
      saveMode,
      copyTitle: saveMode === 'COPY' ? copyTitle.trim() || undefined : undefined,
    };

    try {
      const job = await audioEditorApi.editAudio(track.id, requestPayload);
      const displayTitle =
        saveMode === 'COPY'
          ? requestPayload.copyTitle || track.title || track.fileName
          : track.title || track.fileName;

      // Register background R2 sync task in bottom-right widget and close modal immediately
      useTagSyncStore.getState().startAudioEditSync({
        jobId: job.jobId,
        musicFileId: track.id,
        title: displayTitle,
        saveMode,
        request: requestPayload,
      });

      onCloseOverwriteConfirm();
      onClose();
    } catch (err) {
      onCloseOverwriteConfirm();
      const msg = extractApiErrorMessage(err, '음원 편집 저장 중 오류가 발생했습니다.');
      setSubmitError(msg);
    } finally {
      setIsSaving(false);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving || durationMs <= 0) {
      return;
    }

    if (saveMode === 'OVERWRITE' && !hasAnyChange) {
      setSubmitError('변경된 편집 내용이 없습니다. 구간을 자르거나 음량/페이드를 조절해 주세요.');
      return;
    }

    if (saveMode === 'OVERWRITE') {
      preview.pause();
      setSubmitError(null);
      onRequestOverwriteConfirm(() => {
        void executeSave();
      });
      return;
    }

    void executeSave();
  };

  return (
    <form onSubmit={handleSave} className="space-y-4">
      {/* Track Context Header */}
      <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-white/[0.03] border border-white/[0.08]">
        <div className="flex items-center gap-3 min-w-0">
          <TrackArtwork
            trackId={track.id}
            hasArtwork={track.hasArtwork}
            artworkUrl={track.artworkUrl}
            title={track.title}
            size="md"
          />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-neutral-100 truncate">
              {track.title || track.fileName}
            </p>
            <p className="text-xs text-neutral-400 truncate">
              {track.artist || '알 수 없는 아티스트'} · {formatBytes(track.fileSize)}
            </p>
          </div>
        </div>
        <span className="shrink-0 inline-flex items-center gap-1.5 text-[11px] font-mono text-neutral-400 px-2.5 py-1 rounded-md bg-white/[0.04] border border-white/[0.06]">
          <Scissors className="w-3.5 h-3.5 text-[#8590ea]" />
          <span>{formatMsToPreciseTime(durationMs)}</span>
        </span>
      </div>

      {isSyncingTags ? (
        <div className="flex items-start gap-2 p-3 rounded-lg bg-amber-500/10 border border-amber-500/20 text-xs text-amber-300">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            현재 태그 동기화가 진행 중인 음원입니다. 동기화가 완료된 후 편집할 수 있습니다.
          </span>
        </div>
      ) : null}

      {submitError ? (
        <div className="flex items-start gap-2 p-3 rounded-lg bg-red-500/10 border border-red-500/20 text-xs text-red-400">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{submitError}</span>
        </div>
      ) : null}

      {/* Waveform Loading / Error / Editor */}
      {isWaveformLoading ? (
        <div className="h-44 rounded-xl bg-[#08090a] border border-white/[0.08] flex flex-col items-center justify-center gap-3">
          <Spinner size="md" className="text-[#8590ea]" />
          <p className="text-xs text-neutral-400">오디오 파형을 분석하고 있습니다...</p>
        </div>
      ) : isWaveformError || !waveform ? (
        <div className="h-44 rounded-xl bg-[#08090a] border border-red-500/20 flex flex-col items-center justify-center gap-3 p-4 text-center">
          <p className="text-xs text-red-400">
            {extractApiErrorMessage(waveformError, '파형 데이터를 불러오지 못했습니다.')}
          </p>
          <Button type="button" variant="secondary" size="sm" onClick={() => refetchWaveform()}>
            다시 시도
          </Button>
        </div>
      ) : (
        <>
          <WaveformTrimmer
            peaks={waveform.peaks}
            durationMs={durationMs}
            startMs={startMs}
            endMs={endMs}
            currentMs={preview.currentMs}
            fadeInMs={fadeInMs}
            fadeOutMs={fadeOutMs}
            disabled={isSaving}
            onRangeChange={handleRangeChange}
            onSeekMs={preview.seekToMs}
          />

          {/* Preview Transport Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-white/[0.03] border border-white/[0.08]">
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={isSaving}
                title="재생 / 일시정지 (Space)"
                onClick={() => void preview.togglePlay()}
              >
                {preview.isPlaying ? (
                  <>
                    <Pause className="w-3.5 h-3.5 fill-current" />
                    <span>일시정지</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>구간 미리듣기</span>
                  </>
                )}
              </Button>

              <button
                type="button"
                disabled={isSaving}
                onClick={preview.toggleLoop}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                  preview.isLooping
                    ? 'bg-[#5e6ad2]/20 border-[#5e6ad2]/50 text-[#a5aeff]'
                    : 'bg-white/[0.04] border-white/[0.08] text-neutral-400 hover:text-white'
                }`}
              >
                <Repeat className="w-3.5 h-3.5" />
                <span>반복</span>
              </button>
            </div>

            <div className="flex items-center gap-2 text-xs">
              <span className="px-2.5 py-1 rounded-full bg-[#5e6ad2]/15 border border-[#5e6ad2]/30 text-[#a5aeff] font-medium font-mono tabular-nums">
                선택 {formatMsToPreciseTime(selectionDurationMs)} / 전체{' '}
                {formatMsToPreciseTime(durationMs)}
              </span>
              {isTrimmed ? (
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => handleRangeChange(0, durationMs)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-neutral-400 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
                  title="선택 구간을 전체로 되돌리기"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>구간 초기화</span>
                </button>
              ) : null}
            </div>
          </div>

          {preview.previewError ? (
            <p className="text-[11px] text-amber-400 px-1">{preview.previewError}</p>
          ) : !preview.isBoostSupported && gainDb > 0 ? (
            <p className="text-[11px] text-neutral-400 px-1">
              브라우저 미리듣기 환경 제한으로 +dB 증폭은 저장 시 최종 오디오에 정확히 반영됩니다.
            </p>
          ) : null}

          <VolumeControls
            gainDb={gainDb}
            normalize={normalize}
            fadeInMs={fadeInMs}
            fadeOutMs={fadeOutMs}
            maxFadeInMs={Math.max(0, selectionDurationMs - fadeOutMs)}
            maxFadeOutMs={Math.max(0, selectionDurationMs - fadeInMs)}
            disabled={isSaving}
            onGainChange={setGainDb}
            onNormalizeChange={setNormalize}
            onFadeInChange={handleFadeInChange}
            onFadeOutChange={handleFadeOutChange}
          />

          {/* Save Mode Options */}
          <div className="rounded-xl bg-white/[0.02] border border-white/[0.08] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-neutral-200">저장 방식</span>
              <span className="text-[11px] text-neutral-400">
                결과 길이 {formatMsToPreciseTime(selectionDurationMs)}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                disabled={isSaving}
                onClick={() => setSaveMode('COPY')}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                  saveMode === 'COPY'
                    ? 'bg-[#5e6ad2]/15 border-[#5e6ad2]/60 text-white'
                    : 'bg-white/[0.02] border-white/[0.08] text-neutral-400 hover:bg-white/[0.04]'
                }`}
              >
                <p className="text-xs font-semibold">새 음원으로 저장 (사본)</p>
                <p className="text-[11px] text-neutral-400 mt-0.5">
                  원본을 유지하고 편집된 곡을 추가합니다.
                </p>
              </button>

              <button
                type="button"
                disabled={isSaving}
                onClick={() => setSaveMode('OVERWRITE')}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                  saveMode === 'OVERWRITE'
                    ? 'bg-[#5e6ad2]/15 border-[#5e6ad2]/60 text-white'
                    : 'bg-white/[0.02] border-white/[0.08] text-neutral-400 hover:bg-white/[0.04]'
                }`}
              >
                <p className="text-xs font-semibold">원본 덮어쓰기</p>
                <p className="text-[11px] text-neutral-400 mt-0.5">
                  기존 곡과 플레이리스트를 유지한 채 교체합니다.
                </p>
              </button>
            </div>

            {saveMode === 'COPY' ? (
              <div>
                <label className="block text-xs font-medium text-neutral-300 mb-1.5">
                  사본 곡 제목
                </label>
                <Input
                  value={copyTitle}
                  onChange={(e) => setCopyTitle(e.target.value)}
                  placeholder="저장할 곡 제목을 입력하세요"
                  disabled={isSaving}
                />
              </div>
            ) : null}
          </div>
        </>
      )}

      {/* Footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-white/[0.08]">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={isSaving || isWaveformLoading || !waveform}
          onClick={handleResetAll}
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>전체 초기화</span>
        </Button>

        <div className="flex items-center gap-2">
          <Button type="button" variant="secondary" onClick={onClose} disabled={isSaving}>
            취소
          </Button>
          <Button
            type="submit"
            variant="primary"
            isLoading={isSaving}
            disabled={isWaveformLoading || isWaveformError || !waveform || isSyncingTags}
          >
            {saveMode === 'OVERWRITE' ? '원본 덮어쓰기' : '사본으로 저장'}
          </Button>
        </div>
      </div>
    </form>
  );
};

export const AudioEditorModal: React.FC<AudioEditorModalProps> = ({ isOpen, onClose, track }) => {
  const [isSaving, setIsSaving] = useState(false);
  const [isOverwriteConfirmOpen, setIsOverwriteConfirmOpen] = useState(false);
  const confirmActionRef = useRef<(() => void) | null>(null);

  const handleRequestOverwriteConfirm = useCallback((action: () => void) => {
    confirmActionRef.current = action;
    setIsOverwriteConfirmOpen(true);
  }, []);

  const handleCloseOverwriteConfirm = useCallback(() => {
    setIsOverwriteConfirmOpen(false);
    confirmActionRef.current = null;
  }, []);

  const handleModalClose = useCallback(() => {
    if (isOverwriteConfirmOpen || isSaving) {
      return;
    }
    onClose();
  }, [isOverwriteConfirmOpen, isSaving, onClose]);

  const trackLabel = track?.title?.trim() || track?.fileName || '선택한 음원';

  return (
    <>
      <Modal isOpen={isOpen} onClose={handleModalClose} title="음원 편집" maxWidth="2xl">
        {track ? (
          <AudioEditorContent
            key={track.id}
            track={track}
            isSaving={isSaving}
            isOverwriteConfirmOpen={isOverwriteConfirmOpen}
            setIsSaving={setIsSaving}
            onRequestOverwriteConfirm={handleRequestOverwriteConfirm}
            onCloseOverwriteConfirm={handleCloseOverwriteConfirm}
            onClose={onClose}
          />
        ) : null}
      </Modal>

      <ConfirmDialog
        isOpen={isOpen && isOverwriteConfirmOpen}
        onClose={() => {
          if (!isSaving) {
            handleCloseOverwriteConfirm();
          }
        }}
        onConfirm={() => {
          confirmActionRef.current?.();
        }}
        title="원본 음원 덮어쓰기"
        message={`"${trackLabel}"의 기존 원본 오디오 파일이 편집된 음원으로 영구 대체됩니다. 덮어쓴 뒤에는 이전 원본 오디오를 복구할 수 없으며, 플레이리스트와 재생 기록은 유지됩니다. 계속 진행하시겠습니까?`}
        confirmLabel="덮어쓰기 저장"
        cancelLabel="취소"
        isLoading={isSaving}
      />
    </>
  );
};
