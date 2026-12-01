import { apiClient } from './client';
import type {
  AddPlaylistTracksResponse,
  CreatePlaylistRequest,
  PlaylistDetailDto,
  PlaylistSummaryDto,
  UpdatePlaylistRequest,
} from '../types/playlist';

export const playlistApi = {
  async listPlaylists(): Promise<PlaylistSummaryDto[]> {
    const response = await apiClient.get<PlaylistSummaryDto[]>('/playlists');
    return response.data;
  },

  async createPlaylist(request: CreatePlaylistRequest): Promise<PlaylistSummaryDto> {
    const response = await apiClient.post<PlaylistSummaryDto>('/playlists', request);
    return response.data;
  },

  async getPlaylistDetail(id: number): Promise<PlaylistDetailDto> {
    const response = await apiClient.get<PlaylistDetailDto>(`/playlists/${id}`);
    return response.data;
  },

  async updatePlaylist(id: number, request: UpdatePlaylistRequest): Promise<PlaylistSummaryDto> {
    const response = await apiClient.patch<PlaylistSummaryDto>(`/playlists/${id}`, request);
    return response.data;
  },

  async deletePlaylist(id: number): Promise<void> {
    await apiClient.delete(`/playlists/${id}`);
  },

  async addTracks(playlistId: number, musicFileIds: number[]): Promise<AddPlaylistTracksResponse> {
    const response = await apiClient.post<AddPlaylistTracksResponse>(
      `/playlists/${playlistId}/tracks`,
      { musicFileIds },
    );
    return response.data;
  },

  async removeTrack(playlistId: number, itemId: number): Promise<void> {
    await apiClient.delete(`/playlists/${playlistId}/tracks/${itemId}`);
  },

  async reorderTracks(playlistId: number, orderedItemIds: number[]): Promise<PlaylistDetailDto> {
    const response = await apiClient.put<PlaylistDetailDto>(
      `/playlists/${playlistId}/tracks/order`,
      {
        orderedItemIds,
      },
    );
    return response.data;
  },
};
