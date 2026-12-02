import { create } from 'zustand';
import { musicApi } from '../api/musicApi';
import { audioEditorApi } from '../api/audioEditorApi';
import type {
  AudioEditJobResponse,
  AudioEditJobStatus,
  AudioEditRequest,
  AudioEditSaveMode,
} from '../types/audioEditor';
import { useAuthStore } from './authStore';
import { usePlayerStore } from './playerStore';

export type SyncTaskKind = 'tag' | 'audio-edit';

export interface TagSyncTask {
  id: string;
  kind: SyncTaskKind;
  trackId: number;
  title: string;
  status: 'syncing' | 'completed' | 'error';
  stage?: AudioEditJobStatus;
  saveMode?: AudioEditSaveMode;
  editRequest?: AudioEditRequest;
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

interface TagSyncState {
  tasks: TagSyncTask[];
  startSync: (trackId: number, title: string) => string;
  startAudioEditSync: (params: StartAudioEditSyncParams) => string;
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

export const useTagSyncStore = create<TagSyncState>((set, get) => ({
  tasks: [],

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
      if (task.kind === 'audio-edit' && task.editRequest) {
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
