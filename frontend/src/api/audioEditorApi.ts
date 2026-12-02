import { apiClient } from './client';
import type { AudioEditRequest, AudioEditResponse, WaveformResponse } from '../types/audioEditor';

export const audioEditorApi = {
  async getWaveform(musicFileId: number, samples = 240): Promise<WaveformResponse> {
    const response = await apiClient.get<WaveformResponse>(`/music-files/${musicFileId}/waveform`, {
      params: { samples },
    });
    return response.data;
  },

  async editAudio(musicFileId: number, request: AudioEditRequest): Promise<AudioEditResponse> {
    const response = await apiClient.post<AudioEditResponse>(
      `/music-files/${musicFileId}/edit`,
      request,
    );
    return response.data;
  },
};
