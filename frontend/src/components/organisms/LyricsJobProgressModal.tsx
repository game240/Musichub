import React, { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AxiosError } from 'axios';
import { AlertCircle, AudioLines, CheckCircle2, Circle, Code2, RotateCcw } from 'lucide-react';
import { lyricsApi } from '../../api/lyricsApi';
import { useTagSyncStore } from '../../stores/tagSyncStore';
import type { LyricsFetchSource, LyricsJobStepLog } from '../../types/lyrics';
import { cn } from '../../utils/cn';
import { formatSeconds } from '../../utils/formatTime';
import { parseLyrics } from '../../utils/lrc';
import { LYRICS_QUOTA_QUERY_KEY, useLyricsQuota } from '../../utils/useLyricsQuota';
import { Badge } from '../atoms/Badge';
import { Button } from '../atoms/Button';
import { Spinner } from '../atoms/Spinner';
import { LyricsQuotaInfo } from './LyricsQuotaInfo';
import { Modal } from './Modal';

const getSourceLabel = (source?: LyricsFetchSource | null): string | null => {
  switch (source) {
    case 'LRCLIB':
      return '가사 DB';
    case 'LRCLIB_AI_NORMALIZED':
      return '표기 보정 검색';
    case 'LRCLIB_AUDIO_IDENTIFIED':
      return '음원 식별 DB 검색';
    case 'AI_AUDIO':
      return 'AI 음원 분석';
    default:
      return null;
  }
};

const renderStepNode = (step: LyricsJobStepLog) => {
  switch (step.status) {
    case 'DONE':
      return <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />;
    case 'ACTIVE':
      return <Spinner size="sm" className="shrink-0" />;
    case 'FAILED':
      return <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />;
    default:
      return <Circle className="w-3.5 h-3.5 text-neutral-600 shrink-0" />;
  }
};

export const LyricsJobProgressModal: React.FC = () => {
  const queryClient = useQueryClient();
  const activeLyricsModalJobId = useTagSyncStore((state) => state.activeLyricsModalJobId);
  const startLyricsAutoFetchSync = useTagSyncStore((state) => state.startLyricsAutoFetchSync);
  const openLyricsProgressModal = useTagSyncStore((state) => state.openLyricsProgressModal);
  const closeLyricsProgressModal = useTagSyncStore((state) => state.closeLyricsProgressModal);
  const applyLyricsJobResult = useTagSyncStore((state) => state.applyLyricsJobResult);
  const retrySync = useTagSyncStore((state) => state.retrySync);
  const task = useTagSyncStore((state) =>
    state.tasks.find((t) => t.kind === 'lyrics-ai' && t.jobId === state.activeLyricsModalJobId),
  );

  const { quota, remainingSeconds, isExhausted, refetchQuota } = useLyricsQuota(
    Boolean(activeLyricsModalJobId),
  );
  const [isApplying, setIsApplying] = useState(false);
  const [isRerunningAi, setIsRerunningAi] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [showRawLrc, setShowRawLrc] = useState(false);

  const parsedPreview = useMemo(() => {
    return parseLyrics(task?.previewLyrics);
  }, [task?.previewLyrics]);

  if (!activeLyricsModalJobId || !task) {
    return null;
  }

  const isRunning = task.status === 'syncing';
  const isCompleted = task.status === 'completed';
  const isFailed = task.status === 'error';
  const sourceLabel = getSourceLabel(task.lyricsSource);

  // Filter out skipped steps once completed so fast DB hits stay visually clean
  const visibleSteps = (task.lyricsSteps ?? []).filter(
    (step) => !(isCompleted && step.status === 'SKIPPED'),
  );

  const handleApply = async () => {
    setApplyError(null);
    setIsApplying(true);
    try {
      const result = await applyLyricsJobResult(task.id);
      if (result) {
        queryClient.invalidateQueries({ queryKey: ['music-file', result.musicFileId] });
        queryClient.invalidateQueries({ queryKey: ['music-files'] });
        queryClient.invalidateQueries({ queryKey: ['recently-played'] });
        queryClient.invalidateQueries({ queryKey: ['playlists'] });
        queryClient.invalidateQueries({ queryKey: ['playlist'] });
      }
      closeLyricsProgressModal();
    } catch (err: unknown) {
      setApplyError(err instanceof Error ? err.message : '가사 적용에 실패했습니다.');
    } finally {
      setIsApplying(false);
    }
  };

  const handleRetry = async () => {
    setApplyError(null);
    await retrySync(task.id);
    void queryClient.invalidateQueries({ queryKey: LYRICS_QUOTA_QUERY_KEY });
  };

  const handleRerunAiOnly = async () => {
    if (isExhausted || isRerunningAi || isApplying) {
      return;
    }
    setApplyError(null);
    setIsRerunningAi(true);
    const request = {
      title: task.lyricsRequest?.title ?? task.title,
      artist: task.lyricsRequest?.artist,
      mode: 'ORIGINAL' as const,
      applyStrategy: 'PREVIEW_ONLY' as const,
      strategy: 'AI_AUDIO_ONLY' as const,
    };

    try {
      const job = await lyricsApi.startAutoFetch(task.trackId, request);
      void queryClient.invalidateQueries({ queryKey: LYRICS_QUOTA_QUERY_KEY });
      startLyricsAutoFetchSync({
        job,
        title: task.title,
        request,
      });
      openLyricsProgressModal(job.jobId);
    } catch (err: unknown) {
      void refetchQuota();
      if (err instanceof AxiosError) {
        const apiMessage = (err.response?.data as { message?: string } | undefined)?.message;
        setApplyError(apiMessage || 'AI 음원 직접 분석 시작에 실패했습니다.');
      } else {
        setApplyError(
          err instanceof Error ? err.message : 'AI 음원 직접 분석 시작에 실패했습니다.',
        );
      }
    } finally {
      setIsRerunningAi(false);
    }
  };

  return (
    <Modal
      isOpen={Boolean(activeLyricsModalJobId)}
      onClose={closeLyricsProgressModal}
      title="가사 가져오기 진행 상황"
      maxWidth="lg"
    >
      <div className="space-y-4">
        {/* Track & Status Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/8">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-neutral-100 truncate">{task.title}</p>
            <p className="text-xs text-neutral-400">
              {isRunning
                ? '가사를 찾고 재생 싱크를 맞추고 있습니다.'
                : isCompleted
                  ? task.autoApplied
                    ? '가사를 저장하고 곡 정보에 반영했습니다.'
                    : '가사를 찾았습니다. 미리보기를 확인한 뒤 적용해 주세요.'
                  : '가사를 가져오는 중 문제가 발생했습니다.'}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {sourceLabel && <Badge variant="info">{sourceLabel}</Badge>}
            {isRunning && <Badge variant="info">진행 중</Badge>}
            {isCompleted && (
              <Badge variant={task.autoApplied ? 'success' : 'warning'}>
                {task.autoApplied ? '저장 완료' : '적용 대기'}
              </Badge>
            )}
            {isFailed && <Badge variant="danger">실패</Badge>}
          </div>
        </div>

        {/* Clean Vertical Stepper */}
        <div className="relative pl-1 space-y-3">
          {visibleSteps.map((step, index) => {
            const isLast = index === visibleSteps.length - 1;
            const isMuted = step.status === 'SKIPPED' || step.status === 'PENDING';

            return (
              <div key={step.stage} className="relative flex items-start gap-3">
                {!isLast && (
                  <span
                    aria-hidden="true"
                    className="absolute left-[7px] top-5 bottom-[-12px] w-px bg-white/8"
                  />
                )}
                <div className="relative z-10 flex h-4 w-4 items-center justify-center bg-[#0f1011] mt-0.5">
                  {renderStepNode(step)}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p
                      className={cn(
                        'text-xs font-medium',
                        isMuted ? 'text-neutral-500' : 'text-neutral-100',
                      )}
                    >
                      {step.label}
                    </p>
                    {step.status === 'SKIPPED' && (
                      <span className="text-[10px] text-neutral-500">건너뜀</span>
                    )}
                  </div>
                  {step.detail && step.status !== 'SKIPPED' && (
                    <p className="text-[11px] text-neutral-400 mt-0.5 leading-relaxed">
                      {step.detail}
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Error notice */}
        {(isFailed || applyError) && (
          <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/25 text-xs text-red-300">
            {applyError || task.errorMessage}
          </div>
        )}

        {/* Formatted or Raw Lyrics Preview */}
        {isCompleted && task.previewLyrics && (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-neutral-300">가사 미리보기</span>
              <button
                type="button"
                onClick={() => setShowRawLrc((prev) => !prev)}
                className={cn(
                  'inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] border transition-colors cursor-pointer',
                  showRawLrc
                    ? 'border-[#5e6ad2]/40 bg-[#5e6ad2]/15 text-[#b5bdf6]'
                    : 'border-white/8 bg-white/3 text-neutral-400 hover:text-neutral-200',
                )}
              >
                <Code2 className="w-3 h-3" />
                LRC 원문
              </button>
            </div>

            {showRawLrc || parsedPreview.mode !== 'synced' ? (
              <pre className="max-h-56 overflow-y-auto p-3 rounded-xl bg-[#08090a] border border-white/8 text-xs font-mono text-neutral-300 whitespace-pre-wrap leading-relaxed [scrollbar-width:thin]">
                {task.previewLyrics}
              </pre>
            ) : (
              <div className="max-h-56 overflow-y-auto rounded-xl bg-[#08090a] border border-white/8 p-2.5 space-y-1 [scrollbar-width:thin]">
                {parsedPreview.lines.map((line, idx) => (
                  <div
                    key={`${line.timeSec}-${idx}`}
                    className="flex items-baseline gap-2.5 px-2 py-1 rounded-lg hover:bg-white/4"
                  >
                    <span className="text-[11px] font-mono tabular-nums text-[#8590ea] shrink-0">
                      {formatSeconds(line.timeSec)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs text-neutral-200 leading-relaxed">
                        {line.text || '•••'}
                      </p>
                      {line.translation && (
                        <p className="text-[11px] text-neutral-400">{line.translation}</p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Footer */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-white/8">
          {isRunning ? (
            <p className="text-[11px] text-neutral-500">
              창을 닫아도 계속 진행되며 우측 하단 위젯에서 언제든 다시 열 수 있습니다.
            </p>
          ) : (
            <LyricsQuotaInfo
              quota={quota}
              remainingSeconds={remainingSeconds}
              isExhausted={isExhausted}
              className="text-[11px]"
            />
          )}

          {(isFailed || isCompleted) && (
            <div className="flex flex-wrap items-center justify-end gap-2">
              {isFailed && (
                <Button type="button" variant="secondary" size="sm" onClick={handleRetry}>
                  <RotateCcw className="w-3.5 h-3.5" />
                  다시 시도
                </Button>
              )}

              {isCompleted && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={handleRerunAiOnly}
                  disabled={isApplying || isRerunningAi || isExhausted}
                  title={
                    isExhausted
                      ? '요청 한도에 도달했습니다. 초기화 후 다시 시도할 수 있습니다.'
                      : 'DB 검색 없이 음원에서 직접 AI로 가사를 다시 생성합니다.'
                  }
                >
                  {isRerunningAi ? (
                    <span className="flex items-center gap-1.5">
                      <Spinner size="sm" /> 시작 중...
                    </span>
                  ) : (
                    <>
                      <AudioLines className="w-3.5 h-3.5 text-[#8590ea]" />
                      {task.lyricsStrategy === 'AI_AUDIO_ONLY'
                        ? 'AI로 다시 생성'
                        : 'AI로만 다시 찾기'}
                    </>
                  )}
                </Button>
              )}

              {isCompleted && !task.autoApplied && task.previewLyrics && (
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={handleApply}
                  disabled={isApplying || isRerunningAi}
                >
                  {isApplying ? (
                    <span className="flex items-center gap-1.5">
                      <Spinner size="sm" /> 적용 중...
                    </span>
                  ) : task.hadExistingLyrics === false ? (
                    '가사 적용하기'
                  ) : (
                    '기존 가사에 덮어쓰기'
                  )}
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
};
