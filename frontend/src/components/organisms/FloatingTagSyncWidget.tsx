import React, { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, AlertCircle, X, RotateCcw, ChevronRight } from 'lucide-react';
import { useTagSyncStore, type TagSyncTask } from '../../stores/tagSyncStore';
import type { AudioEditJobResponse } from '../../types/audioEditor';
import type { LyricsFetchJobResponse, LyricsFetchStage } from '../../types/lyrics';
import { Spinner } from '../atoms/Spinner';

const getLyricsStageMessage = (stage?: LyricsFetchStage): string => {
  switch (stage) {
    case 'SEARCHING_DB':
      return '가사 검색 중...';
    case 'NORMALIZING_QUERY':
      return '다른 표기로 다시 찾는 중...';
    case 'PREPARING_AUDIO':
      return '음원 분석 준비 중...';
    case 'ALIGNING_TIMELINE':
      return '가사 싱크 맞추는 중...';
    case 'SAVING':
      return '가사 저장 중...';
    default:
      return '가사 가져오기 준비 중...';
  }
};

const getStatusMessage = (task: TagSyncTask): string => {
  if (task.kind === 'lyrics-ai') {
    if (task.status === 'syncing') {
      return getLyricsStageMessage(task.lyricsStage);
    }
    if (task.status === 'completed') {
      return task.autoApplied ? '가사 자동 반영 완료' : '가사 적용 대기 중';
    }
    return '가사 가져오기 실패';
  }

  if (task.kind === 'audio-edit') {
    if (task.status === 'syncing') {
      return '클라우드 저장소에 반영 중...';
    }
    if (task.status === 'completed') {
      return task.saveMode === 'OVERWRITE'
        ? '원본 음원 클라우드 반영 완료'
        : '편집본 사본 클라우드 저장 완료';
    }
    return task.errorMessage || '음원 편집 반영 중 오류 발생';
  }

  if (task.status === 'syncing') {
    return '클라우드 오디오 파일 태그 동기화 중...';
  }
  if (task.status === 'completed') {
    return '클라우드 파일 태그 동기화 완료';
  }
  return task.errorMessage || '동기화 중 오류 발생';
};

export const FloatingTagSyncWidget: React.FC = () => {
  const queryClient = useQueryClient();
  const { tasks, retrySync, removeTask, openLyricsProgressModal } = useTagSyncStore();

  useEffect(() => {
    const handleAudioEditCompleted = (event: Event) => {
      const detail = (event as CustomEvent<AudioEditJobResponse>).detail;
      queryClient.invalidateQueries({ queryKey: ['music-files'] });
      queryClient.invalidateQueries({ queryKey: ['recently-played'] });
      queryClient.invalidateQueries({ queryKey: ['playlists'] });
      queryClient.invalidateQueries({ queryKey: ['playlist'] });
      if (detail?.musicFileId) {
        queryClient.removeQueries({ queryKey: ['audio-waveform', detail.musicFileId] });
      }
    };

    const handleLyricsJobCompleted = (event: Event) => {
      const detail = (event as CustomEvent<LyricsFetchJobResponse>).detail;
      if (detail?.musicFile) {
        queryClient.setQueryData(['music-file', detail.musicFile.id], detail.musicFile);
      } else if (detail?.musicFileId) {
        queryClient.invalidateQueries({ queryKey: ['music-file', detail.musicFileId] });
      }
      if (detail?.autoApplied) {
        queryClient.invalidateQueries({ queryKey: ['music-files'] });
        queryClient.invalidateQueries({ queryKey: ['recently-played'] });
        queryClient.invalidateQueries({ queryKey: ['playlists'] });
        queryClient.invalidateQueries({ queryKey: ['playlist'] });
      }
    };

    window.addEventListener('musichub:audio-edit-completed', handleAudioEditCompleted);
    window.addEventListener('musichub:lyrics-job-completed', handleLyricsJobCompleted);
    return () => {
      window.removeEventListener('musichub:audio-edit-completed', handleAudioEditCompleted);
      window.removeEventListener('musichub:lyrics-job-completed', handleLyricsJobCompleted);
    };
  }, [queryClient]);

  if (tasks.length === 0) {
    return null;
  }

  return (
    <aside
      aria-label="클라우드 동기화 상태"
      className="fixed bottom-20 sm:bottom-24 left-4 right-4 sm:left-auto sm:right-6 sm:w-80 max-w-[calc(100vw-32px)] z-50 flex flex-col gap-2 pointer-events-none select-none"
    >
      {tasks.map((task) => {
        const isSyncing = task.status === 'syncing';
        const isCompleted = task.status === 'completed';
        const isError = task.status === 'error';
        const isLyricsInspectable = task.kind === 'lyrics-ai' && Boolean(task.jobId);

        return (
          <div
            key={task.id}
            className={`pointer-events-auto bg-[#0f1011]/95 border backdrop-blur-xl rounded-xl p-3 shadow-2xl flex items-center gap-3 transition-all duration-200 animate-in fade-in slide-in-from-bottom-2 ${
              isError
                ? 'border-red-500/30 bg-red-950/20'
                : isCompleted
                  ? 'border-emerald-500/30'
                  : 'border-white/10'
            }`}
          >
            {isLyricsInspectable ? (
              <button
                type="button"
                onClick={() => openLyricsProgressModal(task.jobId!)}
                className="min-w-0 flex-1 flex items-center gap-3 text-left cursor-pointer group focus:outline-none"
              >
                <div className="shrink-0">
                  {isSyncing && <Spinner size="sm" />}
                  {isCompleted && <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
                  {isError && <AlertCircle className="w-4 h-4 text-red-400" />}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium text-neutral-200 truncate group-hover:text-white transition-colors">
                    {task.title || '음원 파일'}
                  </p>
                  <p className="text-[11px] text-neutral-400 truncate">{getStatusMessage(task)}</p>
                </div>
                <ChevronRight className="w-3.5 h-3.5 text-neutral-500 group-hover:text-neutral-200 shrink-0 transition-colors" />
              </button>
            ) : (
              <>
                {/* Status Icon */}
                <div className="shrink-0">
                  {isSyncing && <Spinner size="sm" />}
                  {isCompleted && <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
                  {isError && <AlertCircle className="w-4 h-4 text-red-400" />}
                </div>

                {/* Content */}
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium text-neutral-200 truncate">
                    {task.title || '음원 파일'}
                  </p>
                  <p className="text-[11px] text-neutral-400 truncate">{getStatusMessage(task)}</p>
                </div>
              </>
            )}

            {/* Action buttons */}
            <div className="flex items-center gap-1.5 shrink-0">
              {isError && task.kind !== 'lyrics-ai' && (
                <button
                  type="button"
                  onClick={() => retrySync(task.id)}
                  className="flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-red-200 hover:text-white bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 rounded-md transition-colors cursor-pointer"
                  title="재동기화 시도"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>재시도</span>
                </button>
              )}

              {!isSyncing && (
                <button
                  type="button"
                  onClick={() => removeTask(task.id)}
                  className="p-1 text-neutral-400 hover:text-white rounded-lg hover:bg-white/5 transition-colors cursor-pointer"
                  title="닫기"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        );
      })}
    </aside>
  );
};
