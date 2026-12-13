import type { MusicFileDto } from '../../types/music';
import type { PlaybackStateDto } from '../../types/playback';

export type RepeatMode = 'OFF' | 'ALL' | 'ONE';

export interface PlaybackContext {
  type: 'playlist';
  playlistId: number;
}

export interface PlayTrackOptions {
  playlist?: MusicFileDto[];
  playlistItemIds?: number[];
  context?: PlaybackContext | null;
  targetIndex?: number;
  preserveShuffle?: boolean;
  shuffle?: boolean;
  initialTimeSec?: number;
}

export interface AddToQueueResult {
  added: boolean;
}

export interface AddTracksToQueueResult {
  addedCount: number;
  duplicateCount: number;
}

export interface ShuffledCycle {
  queue: MusicFileDto[];
  slotIds: (number | null)[];
}

export interface NextTrackCandidate {
  track: MusicFileDto;
  targetIndex: number;
  nextShuffleCycle: ShuffledCycle | null;
}

export interface PlayerState {
  currentTrack: MusicFileDto | null;
  streamUrl: string | null;
  queue: MusicFileDto[];
  shuffledQueue: MusicFileDto[];
  queueSlotIds: (number | null)[];
  shuffledSlotIds: (number | null)[];
  playbackContext: PlaybackContext | null;
  queueIndex: number;
  isPlaying: boolean;
  isLoading: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  isMuted: boolean;
  repeatMode: RepeatMode;
  isShuffle: boolean;

  // Actions
  playTrack: (
    track: MusicFileDto,
    playlistOrOptions?: MusicFileDto[] | PlayTrackOptions,
  ) => Promise<void>;
  unlockAudio: () => void;
  replaceQueueKeepingCurrent: (tracks: MusicFileDto[], expectedCurrentTrackId: number) => void;
  togglePlay: () => void;
  pause: () => void;
  resume: () => void;
  seekTo: (timeInSeconds: number) => void;
  setVolume: (volume: number) => void;
  initVolumeFromUser: (volumePercent: number) => void;
  initPlaybackState: (state: PlaybackStateDto) => void;
  toggleMute: () => void;
  toggleRepeat: () => void;
  toggleShuffle: () => void;
  playNext: () => void;
  playPrev: () => void;
  addToQueue: (track: MusicFileDto) => AddToQueueResult;
  addTracksToQueue: (tracks: MusicFileDto[]) => AddTracksToQueueResult;
  removeFromQueue: (index: number) => void;
  clearQueue: () => void;
  reorderQueue: (fromIndex: number, toIndex: number) => void;
  updateTrackInfo: (track: MusicFileDto) => void;
  invalidateTrackAudio: (track: MusicFileDto) => void;
}
