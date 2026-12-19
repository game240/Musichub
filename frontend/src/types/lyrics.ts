import type { MusicFileDto } from './music';

export type LyricsFetchMode = 'ORIGINAL';

export type LyricsFetchStrategy = 'AUTO' | 'AI_AUDIO_ONLY';

export type LyricsApplyStrategy = 'AUTO_IF_EMPTY' | 'PREVIEW_ONLY';

export type LyricsFetchStage =
  | 'QUEUED'
  | 'SEARCHING_DB'
  | 'NORMALIZING_QUERY'
  | 'PREPARING_AUDIO'
  | 'ALIGNING_TIMELINE'
  | 'SAVING'
  | 'COMPLETED'
  | 'FAILED';

export type LyricsFetchSource =
  'LRCLIB' | 'LRCLIB_AI_NORMALIZED' | 'LRCLIB_AUDIO_IDENTIFIED' | 'AI_AUDIO';

export type LyricsStepStatus = 'PENDING' | 'ACTIVE' | 'DONE' | 'SKIPPED' | 'FAILED';

export interface LyricsJobStepLog {
  stage: LyricsFetchStage;
  label: string;
  detail?: string | null;
  status: LyricsStepStatus;
  updatedAt: string;
}

export interface LyricsQuotaResponse {
  remaining: number;
  limit: number;
  resetAfterSeconds: number;
}

export interface LyricsAutoFetchRequest {
  title?: string;
  artist?: string;
  mode?: LyricsFetchMode;
  applyStrategy?: LyricsApplyStrategy;
  strategy?: LyricsFetchStrategy;
}

export interface LyricsFetchJobResponse {
  jobId: string;
  musicFileId: number;
  mode: LyricsFetchMode;
  strategy?: LyricsFetchStrategy;
  status: LyricsFetchStage;
  source?: LyricsFetchSource | null;
  hadExistingLyrics?: boolean;
  autoApplied: boolean;
  previewLyrics?: string | null;
  steps: LyricsJobStepLog[];
  musicFile?: MusicFileDto | null;
  errorMessage?: string | null;
}
