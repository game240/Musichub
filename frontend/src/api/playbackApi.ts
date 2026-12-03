import { apiClient, getAccessToken } from './client';
import type { PlaybackStateDto, UpdatePlaybackStateRequest } from '../types/playback';

export const playbackApi = {
  async getPlaybackState(): Promise<PlaybackStateDto> {
    const response = await apiClient.get<PlaybackStateDto>('/users/me/playback');
    return response.data;
  },

  async updatePlaybackState(data: UpdatePlaybackStateRequest): Promise<void> {
    await apiClient.put('/users/me/playback', data);
  },

  flushPlaybackStateKeepalive(data: UpdatePlaybackStateRequest): void {
    if (typeof fetch === 'undefined') {
      return;
    }
    const token = getAccessToken();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    void fetch('/api/users/me/playback', {
      method: 'PUT',
      keepalive: true,
      credentials: 'include',
      headers,
      body: JSON.stringify(data),
    }).catch(() => {});
  },
};
