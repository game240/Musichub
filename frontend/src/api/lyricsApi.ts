import { apiClient } from './client';
import type {
  LyricsAutoFetchRequest,
  LyricsFetchJobResponse,
  LyricsQuotaResponse,
} from '../types/lyrics';

export const lyricsApi = {
  async getQuota(): Promise<LyricsQuotaResponse> {
    const response = await apiClient.get<LyricsQuotaResponse>('/music-files/lyrics/quota');
    return response.data;
  },

  async startAutoFetch(
    musicFileId: number,
    request: LyricsAutoFetchRequest,
  ): Promise<LyricsFetchJobResponse> {
    const response = await apiClient.post<LyricsFetchJobResponse>(
      `/music-files/${musicFileId}/lyrics/auto-fetch`,
      request,
    );
    return response.data;
  },

  async getActiveJob(musicFileId: number): Promise<LyricsFetchJobResponse | null> {
    const response = await apiClient.get<LyricsFetchJobResponse>(
      `/music-files/${musicFileId}/lyrics/active-job`,
      {
        validateStatus: (status) => status === 200 || status === 204,
      },
    );
    return response.status === 204 ? null : response.data;
  },

  async getJobStatus(jobId: string): Promise<LyricsFetchJobResponse> {
    const response = await apiClient.get<LyricsFetchJobResponse>(
      `/music-files/lyrics-jobs/${jobId}`,
    );
    return response.data;
  },

  async applyJobResult(jobId: string): Promise<LyricsFetchJobResponse> {
    const response = await apiClient.post<LyricsFetchJobResponse>(
      `/music-files/lyrics-jobs/${jobId}/apply`,
    );
    return response.data;
  },

  async retryJob(jobId: string): Promise<LyricsFetchJobResponse> {
    const response = await apiClient.post<LyricsFetchJobResponse>(
      `/music-files/lyrics-jobs/${jobId}/retry`,
    );
    return response.data;
  },
};
