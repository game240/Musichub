import type { MusicFileDto } from './music';

export type AudioEditSaveMode = 'OVERWRITE' | 'COPY';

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
  normalize: boolean;
  fadeInMs: number;
  fadeOutMs: number;
  saveMode: AudioEditSaveMode;
  copyTitle?: string;
}

export interface AudioEditResponse {
  musicFile: MusicFileDto;
  saveMode: AudioEditSaveMode;
  storageDeltaBytes: number;
}
