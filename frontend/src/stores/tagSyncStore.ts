import axios from 'axios';
import { create } from 'zustand';
import { musicApi } from '../api/musicApi';
import { audioEditorApi } from '../api/audioEditorApi';
import { lyricsApi } from '../api/lyricsApi';
import type {
  AudioEditJobResponse,
  AudioEditJobStatus,
  AudioEditRequest,
  AudioEditSaveMode,
} from '../types/audioEditor';
import type {
  LyricsAutoFetchRequest,
  LyricsFetchJobResponse,
  LyricsFetchSource,
  LyricsFetchStage,
  LyricsFetchStrategy,
  LyricsJobStepLog,
} from '../types/lyrics';
import { useAuthStore } from './authStore';
import { usePlayerStore } from './playerStore';

export type SyncTaskKind = 'tag' | 'audio-edit' | 'lyrics-ai';

export interface TagSyncTask {
  id: string;
  kind: SyncTaskKind;
  trackId: number;
  title: string;
  status: 'syncing' | 'completed' | 'error';
  stage?: AudioEditJobStatus;
  saveMode?: AudioEditSaveMode;
  editRequest?: AudioEditRequest;
  lyricsStage?: LyricsFetchStage;
  lyricsSteps?: LyricsJobStepLog[];
  lyricsSource?: LyricsFetchSource | null;
  lyricsStrategy?: LyricsFetchStrategy;
  hadExistingLyrics?: boolean;
  autoApplied?: boolean;
  previewLyrics?: string | null;
  lyricsRequest?: LyricsAutoFetchRequest;
  jobId?: string;
  errorMessage?: string;
  startedAt: number;
}

export interface StartAudioEditSyncParams {
  jobId: string;
  musicFileId: number;
  title: string;
  saveMode: AudioEditSaveMode;
  request: AudioEditRequest;
}

export interface StartLyricsAutoFetchSyncParams {
  job: LyricsFetchJobResponse;
  title: string;
  request?: LyricsAutoFetchRequest;
}

interface TagSyncState {
  tasks: TagSyncTask[];
  activeLyricsModalJobId: string | null;
  startSync: (trackId: number, title: string) => string;
  startAudioEditSync: (params: StartAudioEditSyncParams) => string;
  startLyricsAutoFetchSync: (params: StartLyricsAutoFetchSyncParams) => string;
  recoverActiveLyricsJob: (musicFileId: number, title: string) => Promise<void>;
  applyLyricsJobResult: (taskId: string) => Promise<LyricsFetchJobResponse | null>;
  openLyricsProgressModal: (jobId: string) => void;
  closeLyricsProgressModal: () => void;
  retrySync: (id: string) => Promise<void>;
  removeTask: (id: string) => void;
}

const activePollers = new Map<string, ReturnType<typeof setInterval>>();

const setupTagPolling = (
  id: string,
  trackId: number,
  set: (fn: (state: TagSyncState) => Partial<TagSyncState>) => void,
) => {
  let pollCount = 0;
  const maxPolls = 40; // 최대 약 60초 (1.5s * 40)

  const pollInterval = setInterval(async () => {
    pollCount++;

    try {
      const result = await musicApi.getSyncStatus(trackId);

      if (result.status === 'SYNCED') {
        clearInterval(pollInterval);
        activePollers.delete(id);

        set((state) => ({
          tasks: state.tasks.map((t) => (t.id === id ? { ...t, status: 'completed' as const } : t)),
        }));

        // 3.5초 후 위젯에서 자동 제거
        setTimeout(() => {
          set((state) => ({
            tasks: state.tasks.filter((t) => t.id !== id),
          }));
        }, 3500);
      } else if (result.status === 'FAILED') {
        clearInterval(pollInterval);
        activePollers.delete(id);

        set((state) => ({
          tasks: state.tasks.map((t) =>
            t.id === id
              ? {
                  ...t,
                  status: 'error' as const,
                  errorMessage: '클라우드 오디오 파일 태그 쓰기에 실패했습니다.',
                }
              : t,
          ),
        }));
      } else if (pollCount >= maxPolls) {
        clearInterval(pollInterval);
        activePollers.delete(id);

        set((state) => ({
          tasks: state.tasks.map((t) =>
            t.id === id
              ? {
                  ...t,
                  status: 'error' as const,
                  errorMessage: '동기화 응답 시간이 초과되었습니다.',
                }
              : t,
          ),
        }));
      }
    } catch {
      if (pollCount >= maxPolls) {
        clearInterval(pollInterval);
        activePollers.delete(id);
        set((state) => ({
          tasks: state.tasks.map((t) =>
            t.id === id
              ? {
                  ...t,
                  status: 'error' as const,
                  errorMessage: '네트워크 연결 오류로 동기화 상태를 확인할 수 없습니다.',
                }
              : t,
          ),
        }));
      }
    }
  }, 1500);

  activePollers.set(id, pollInterval);
};

const setupAudioEditPolling = (
  id: string,
  jobId: string,
  set: (fn: (state: TagSyncState) => Partial<TagSyncState>) => void,
) => {
  let pollCount = 0;
  const maxPolls = 120; // 최대 약 120초 (1.0s * 120)

  const pollInterval = setInterval(async () => {
    pollCount++;

    try {
      const result: AudioEditJobResponse = await audioEditorApi.getEditJobStatus(jobId);

      if (result.status === 'COMPLETED') {
        clearInterval(pollInterval);
        activePollers.delete(id);

        if (result.storageDeltaBytes) {
          useAuthStore.getState().updateStorageUsage(result.storageDeltaBytes);
        }
        if (result.saveMode === 'OVERWRITE' && result.musicFile) {
          usePlayerStore.getState().invalidateTrackAudio(result.musicFile);
        }
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent<AudioEditJobResponse>('musichub:audio-edit-completed', {
              detail: result,
            }),
          );
        }

        set((state) => ({
          tasks: state.tasks.map((t) =>
            t.id === id
              ? {
                  ...t,
                  status: 'completed' as const,
                  stage: 'COMPLETED',
                }
              : t,
          ),
        }));

        // 3.5초 후 위젯에서 자동 제거
        setTimeout(() => {
          set((state) => ({
            tasks: state.tasks.filter((t) => t.id !== id),
          }));
        }, 3500);
      } else if (result.status === 'FAILED') {
        clearInterval(pollInterval);
        activePollers.delete(id);

        set((state) => ({
          tasks: state.tasks.map((t) =>
            t.id === id
              ? {
                  ...t,
                  status: 'error' as const,
                  stage: 'FAILED',
                  errorMessage:
                    result.errorMessage || '편집된 음원을 클라우드에 반영하는 데 실패했습니다.',
                }
              : t,
          ),
        }));
      } else {
        set((state) => ({
          tasks: state.tasks.map((t) => (t.id === id ? { ...t, stage: result.status } : t)),
        }));

        if (pollCount >= maxPolls) {
          clearInterval(pollInterval);
          activePollers.delete(id);

          set((state) => ({
            tasks: state.tasks.map((t) =>
              t.id === id
                ? {
                    ...t,
                    status: 'error' as const,
                    errorMessage: '클라우드 반영 응답 시간이 초과되었습니다.',
                  }
                : t,
            ),
          }));
        }
      }
    } catch {
      if (pollCount >= maxPolls) {
        clearInterval(pollInterval);
        activePollers.delete(id);
        set((state) => ({
          tasks: state.tasks.map((t) =>
            t.id === id
              ? {
                  ...t,
                  status: 'error' as const,
                  errorMessage: '네트워크 연결 오류로 편집 반영 상태를 확인할 수 없습니다.',
                }
              : t,
          ),
        }));
      }
    }
  }, 1000);

  activePollers.set(id, pollInterval);
};

const setupLyricsPolling = (
  id: string,
  jobId: string,
  set: (fn: (state: TagSyncState) => Partial<TagSyncState>) => void,
  get: () => TagSyncState,
) => {
  let pollCount = 0;
  const maxPolls = 180; // 최대 약 180초 (1.0s * 180)

  const pollInterval = setInterval(async () => {
    pollCount++;

    try {
      const result: LyricsFetchJobResponse = await lyricsApi.getJobStatus(jobId);

      if (result.status === 'COMPLETED') {
        clearInterval(pollInterval);
        activePollers.delete(id);

        const currentTask = get().tasks.find((t) => t.id === id);

        if (result.autoApplied && result.musicFile) {
          usePlayerStore.getState().updateTrackInfo(result.musicFile);
          get().startSync(
            result.musicFileId,
            currentTask?.title || result.musicFile.title || '음원',
          );
        }

        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent<LyricsFetchJobResponse>('musichub:lyrics-job-completed', {
              detail: result,
            }),
          );
        }

        set((state) => ({
          tasks: state.tasks.map((t) =>
            t.id === id
              ? {
                  ...t,
                  status: 'completed' as const,
                  lyricsStage: 'COMPLETED',
                  lyricsSteps: result.steps,
                  lyricsSource: result.source,
                  lyricsStrategy: result.strategy ?? t.lyricsStrategy,
                  hadExistingLyrics: result.hadExistingLyrics ?? t.hadExistingLyrics,
                  autoApplied: result.autoApplied,
                  previewLyrics: result.previewLyrics,
                }
              : t,
          ),
        }));
      } else if (result.status === 'FAILED') {
        clearInterval(pollInterval);
        activePollers.delete(id);

        set((state) => ({
          tasks: state.tasks.map((t) =>
            t.id === id
              ? {
                  ...t,
                  status: 'error' as const,
                  lyricsStage: 'FAILED',
                  lyricsSteps: result.steps,
                  lyricsSource: result.source,
                  lyricsStrategy: result.strategy ?? t.lyricsStrategy,
                  hadExistingLyrics: result.hadExistingLyrics ?? t.hadExistingLyrics,
                  errorMessage: result.errorMessage || '가사를 가져오지 못했습니다.',
                }
              : t,
          ),
        }));
      } else {
        set((state) => ({
          tasks: state.tasks.map((t) =>
            t.id === id
              ? {
                  ...t,
                  lyricsStage: result.status,
                  lyricsSteps: result.steps,
                  lyricsSource: result.source,
                  lyricsStrategy: result.strategy ?? t.lyricsStrategy,
                  hadExistingLyrics: result.hadExistingLyrics ?? t.hadExistingLyrics,
                }
              : t,
          ),
        }));

        if (pollCount >= maxPolls) {
          clearInterval(pollInterval);
          activePollers.delete(id);
          set((state) => ({
            tasks: state.tasks.map((t) =>
              t.id === id
                ? {
                    ...t,
                    status: 'error' as const,
                    lyricsStage: 'FAILED',
                    errorMessage: '가사 생성 응답 시간이 초과되었습니다.',
                  }
                : t,
            ),
          }));
        }
      }
    } catch {
      if (pollCount >= maxPolls) {
        clearInterval(pollInterval);
        activePollers.delete(id);
        set((state) => ({
          tasks: state.tasks.map((t) =>
            t.id === id
              ? {
                  ...t,
                  status: 'error' as const,
                  lyricsStage: 'FAILED',
                  errorMessage: '네트워크 오류로 가사 생성 상태를 확인할 수 없습니다.',
                }
              : t,
          ),
        }));
      }
    }
  }, 1000);

  activePollers.set(id, pollInterval);
};

export const useTagSyncStore = create<TagSyncState>((set, get) => ({
  tasks: [],
  activeLyricsModalJobId: null,

  startSync: (trackId: number, title: string) => {
    const id = `sync-${trackId}-${Date.now()}`;
    const newTask: TagSyncTask = {
      id,
      kind: 'tag',
      trackId,
      title,
      status: 'syncing',
      startedAt: Date.now(),
    };

    set((state) => ({
      tasks: [...state.tasks, newTask],
    }));

    setupTagPolling(id, trackId, set);

    return id;
  },

  startAudioEditSync: ({ jobId, musicFileId, title, saveMode, request }) => {
    const id = `edit-${musicFileId}-${Date.now()}`;
    const newTask: TagSyncTask = {
      id,
      kind: 'audio-edit',
      trackId: musicFileId,
      title,
      status: 'syncing',
      stage: 'UPLOADING',
      saveMode,
      editRequest: request,
      jobId,
      startedAt: Date.now(),
    };

    set((state) => ({
      tasks: [...state.tasks, newTask],
    }));

    setupAudioEditPolling(id, jobId, set);

    return id;
  },

  startLyricsAutoFetchSync: ({ job, title, request }) => {
    const existing = get().tasks.find((t) => t.kind === 'lyrics-ai' && t.jobId === job.jobId);
    if (existing) {
      return existing.id;
    }

    // Replace previous completed/errored lyrics-ai entry for the same track so the widget stays clean
    const staleIds = get()
      .tasks.filter(
        (t) => t.kind === 'lyrics-ai' && t.trackId === job.musicFileId && t.status !== 'syncing',
      )
      .map((t) => t.id);
    staleIds.forEach((staleId) => get().removeTask(staleId));

    const id = `lyrics-${job.musicFileId}-${Date.now()}`;
    const isFinished = job.status === 'COMPLETED';
    const isFailed = job.status === 'FAILED';
    const newTask: TagSyncTask = {
      id,
      kind: 'lyrics-ai',
      trackId: job.musicFileId,
      title,
      status: isFinished ? 'completed' : isFailed ? 'error' : 'syncing',
      lyricsStage: job.status,
      lyricsSteps: job.steps,
      lyricsSource: job.source,
      lyricsStrategy: job.strategy ?? request?.strategy,
      hadExistingLyrics: job.hadExistingLyrics,
      autoApplied: job.autoApplied,
      previewLyrics: job.previewLyrics,
      lyricsRequest: request,
      jobId: job.jobId,
      errorMessage: job.errorMessage || undefined,
      startedAt: Date.now(),
    };

    set((state) => ({
      tasks: [...state.tasks, newTask],
    }));

    if (!isFinished && !isFailed) {
      setupLyricsPolling(id, job.jobId, set, get);
    }

    return id;
  },

  recoverActiveLyricsJob: async (musicFileId: number, title: string) => {
    try {
      const existingActive = get().tasks.find(
        (t) => t.kind === 'lyrics-ai' && t.trackId === musicFileId && t.status === 'syncing',
      );
      if (existingActive) {
        return;
      }
      const activeJob = await lyricsApi.getActiveJob(musicFileId);
      if (activeJob) {
        get().startLyricsAutoFetchSync({ job: activeJob, title });
      }
    } catch {
      // Ignore recovery errors silently
    }
  },

  applyLyricsJobResult: async (taskId: string) => {
    const task = get().tasks.find((t) => t.id === taskId);
    if (!task?.jobId) {
      return null;
    }
    const result = await lyricsApi.applyJobResult(task.jobId);
    if (result.musicFile) {
      usePlayerStore.getState().updateTrackInfo(result.musicFile);
      get().startSync(result.musicFileId, task.title || result.musicFile.title || '음원');
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent<LyricsFetchJobResponse>('musichub:lyrics-job-completed', {
          detail: result,
        }),
      );
    }
    set((state) => ({
      tasks: state.tasks.map((t) =>
        t.id === taskId
          ? {
              ...t,
              autoApplied: true,
              previewLyrics: result.previewLyrics ?? t.previewLyrics,
              lyricsSteps: result.steps,
            }
          : t,
      ),
    }));
    return result;
  },

  openLyricsProgressModal: (jobId: string) => {
    set({ activeLyricsModalJobId: jobId });
  },

  closeLyricsProgressModal: () => {
    set({ activeLyricsModalJobId: null });
  },

  retrySync: async (id: string) => {
    const task = get().tasks.find((t) => t.id === id);
    if (!task) {
      return;
    }

    const existing = activePollers.get(id);
    if (existing) {
      clearInterval(existing);
      activePollers.delete(id);
    }

    set((state) => ({
      tasks: state.tasks.map((t) =>
        t.id === id
          ? {
              ...t,
              status: 'syncing' as const,
              stage: t.kind === 'audio-edit' ? 'UPLOADING' : t.stage,
              errorMessage: undefined,
            }
          : t,
      ),
    }));

    try {
      if (task.kind === 'lyrics-ai') {
        let job: LyricsFetchJobResponse;
        if (task.jobId) {
          try {
            job = await lyricsApi.retryJob(task.jobId);
          } catch (retryErr: unknown) {
            if (axios.isAxiosError(retryErr) && retryErr.response?.status === 404) {
              job = await lyricsApi.startAutoFetch(task.trackId, task.lyricsRequest ?? {});
            } else {
              throw retryErr;
            }
          }
        } else {
          job = await lyricsApi.startAutoFetch(task.trackId, task.lyricsRequest ?? {});
        }
        set((state) => ({
          tasks: state.tasks.map((t) =>
            t.id === id
              ? {
                  ...t,
                  jobId: job.jobId,
                  lyricsStage: job.status,
                  lyricsSteps: job.steps,
                  lyricsSource: job.source,
                }
              : t,
          ),
        }));
        setupLyricsPolling(id, job.jobId, set, get);
      } else if (task.kind === 'audio-edit' && task.editRequest) {
        const job = await audioEditorApi.editAudio(task.trackId, task.editRequest);
        set((state) => ({
          tasks: state.tasks.map((t) =>
            t.id === id ? { ...t, jobId: job.jobId, stage: job.status } : t,
          ),
        }));
        setupAudioEditPolling(id, job.jobId, set);
      } else {
        await musicApi.resyncTags(task.trackId);
        setupTagPolling(id, task.trackId, set);
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : '재동기화 요청 실패';
      set((state) => ({
        tasks: state.tasks.map((t) =>
          t.id === id ? { ...t, status: 'error' as const, errorMessage: message } : t,
        ),
      }));
    }
  },

  removeTask: (id: string) => {
    const timer = activePollers.get(id);
    if (timer) {
      clearInterval(timer);
      activePollers.delete(id);
    }
    set((state) => ({
      tasks: state.tasks.filter((t) => t.id !== id),
    }));
  },
}));
