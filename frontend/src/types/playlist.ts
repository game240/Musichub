import type { MusicFileDto } from './music';

export interface PlaylistSummaryDto {
  id: number;
  name: string;
  description: string | null;
  trackCount: number;
  totalDurationMs: number;
  coverArtworkUrls: string[];
  createdAt: string;
  updatedAt: string;
}

export interface PlaylistItemDto {
  itemId: number;
  position: number;
  addedAt: string;
  track: MusicFileDto;
}

export interface PlaylistDetailDto {
  id: number;
  name: string;
  description: string | null;
  trackCount: number;
  totalDurationMs: number;
  coverArtworkUrls: string[];
  items: PlaylistItemDto[];
  createdAt: string;
  updatedAt: string;
}

export interface CreatePlaylistRequest {
  name: string;
  description?: string | null;
  musicFileIds?: number[];
}

export interface UpdatePlaylistRequest {
  name: string;
  description?: string | null;
}

export interface AddPlaylistTracksResponse {
  addedCount: number;
  totalTrackCount: number;
}
