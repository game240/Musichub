import { apiClient } from './client';
import type {
  AudioEditJobResponse,
  AudioEditRequest,
  AudioPreviewResponse,
  WaveformResponse,
} from '../types/audioEditor';

export const audioEditorApi = {
  async getPreview(musicFileId: number): Promise<AudioPreviewResponse> {
    const response = await apiClient.get<AudioPreviewResponse>(
      `/music-files/${musicFileId}/preview`,
    );
    return response.data;
  },

  async getWaveform(musicFileId: number, samples = 240): Promise<WaveformResponse> {
    const response = await apiClient.get<WaveformResponse>(`/music-files/${musicFileId}/waveform`, {
      params: { samples },
    });
    return response.data;
  },

  async editAudio(musicFileId: number, request: AudioEditRequest): Promise<AudioEditJobResponse> {
    const response = await apiClient.post<AudioEditJobResponse>(
      `/music-files/${musicFileId}/edit`,
      request,
    );
    return response.data;
  },

  async getEditJobStatus(jobId: string): Promise<AudioEditJobResponse> {
    const response = await apiClient.get<AudioEditJobResponse>(`/music-files/edit-jobs/${jobId}`);
    return response.data;
  },
};
