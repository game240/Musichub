import type { MusicFileDto } from './music';

export type AudioEditSaveMode = 'OVERWRITE' | 'COPY';

export type AudioEditJobStatus = 'UPLOADING' | 'COMPLETED' | 'FAILED';

export interface AudioPreviewResponse {
  musicFileId: number;
  durationMs: number | null;
  previewUrl: string;
}

export interface WaveformResponse {
  musicFileId: number;
  durationMs: number;
  sampleCount: number;
  peaks: number[];
  previewUrl: string;
}

export interface AudioEditRequest {
  startMs: number;
  endMs: number;
  gainDb: number;
  fadeInMs: number;
  fadeOutMs: number;
  saveMode: AudioEditSaveMode;
  copyTitle?: string;
}

export interface AudioEditJobResponse {
  jobId: string;
  musicFileId: number;
  saveMode: AudioEditSaveMode;
  status: AudioEditJobStatus;
  renderedDurationMs?: number | null;
  renderedFileSize?: number | null;
  musicFile?: MusicFileDto | null;
  storageDeltaBytes?: number | null;
  errorMessage?: string | null;
}
