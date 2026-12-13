import type { MusicFileDto } from '../../types/music';
import type {
  NextTrackCandidate,
  PlaybackContext,
  PlayerState,
  PlayTrackOptions,
  RepeatMode,
  ShuffledCycle,
} from './types';

export function fisherYatesShuffle<T>(array: T[]): T[] {
  const result = [...array];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const temp = result[i];
    result[i] = result[j];
    result[j] = temp;
  }
  return result;
}

export function shuffleQueueWithSlots(
  tracks: MusicFileDto[],
  slotIds: (number | null)[],
): ShuffledCycle {
  const indices = fisherYatesShuffle(tracks.map((_, idx) => idx));
  return {
    queue: indices.map((idx) => tracks[idx]),
    slotIds: indices.map((idx) => slotIds[idx] ?? null),
  };
}

export function resolveNextTrackCandidate(params: {
  queue: MusicFileDto[];
  shuffledQueue: MusicFileDto[];
  queueSlotIds: (number | null)[];
  shuffledSlotIds: (number | null)[];
  queueIndex: number;
  isShuffle: boolean;
  repeatMode: RepeatMode;
  pendingNextShuffleCycle: ShuffledCycle | null;
}): { candidate: NextTrackCandidate | null; generatedNextCycle: ShuffledCycle | null } {
  const isShuffleActive = params.isShuffle && params.shuffledQueue.length > 0;
  const activeQueue = isShuffleActive ? params.shuffledQueue : params.queue;
  const activeSlots = isShuffleActive ? params.shuffledSlotIds : params.queueSlotIds;

  if (activeQueue.length === 0) {
    return { candidate: null, generatedNextCycle: null };
  }

  const nextIndex = params.queueIndex + 1;
  if (nextIndex < activeQueue.length) {
    const track = activeQueue[nextIndex];
    return {
      candidate: track ? { track, targetIndex: nextIndex, nextShuffleCycle: null } : null,
      generatedNextCycle: null,
    };
  }

  if (params.repeatMode !== 'ALL') {
    return { candidate: null, generatedNextCycle: null };
  }

  if (isShuffleActive) {
    const cycle =
      params.pendingNextShuffleCycle &&
      params.pendingNextShuffleCycle.queue.length === activeQueue.length
        ? params.pendingNextShuffleCycle
        : shuffleQueueWithSlots(activeQueue, activeSlots);
    const firstTrack = cycle.queue[0];
    return {
      candidate: firstTrack ? { track: firstTrack, targetIndex: 0, nextShuffleCycle: cycle } : null,
      generatedNextCycle: cycle,
    };
  }

  const firstTrack = activeQueue[0];
  return {
    candidate: firstTrack ? { track: firstTrack, targetIndex: 0, nextShuffleCycle: null } : null,
    generatedNextCycle: null,
  };
}

export function resolveQueueForPlayTrack(
  state: Pick<
    PlayerState,
    'queue' | 'shuffledQueue' | 'queueSlotIds' | 'shuffledSlotIds' | 'playbackContext' | 'isShuffle'
  >,
  track: MusicFileDto,
  playlistOrOptions?: MusicFileDto[] | PlayTrackOptions,
): {
  updatedQueue: MusicFileDto[];
  updatedShuffledQueue: MusicFileDto[];
  updatedQueueSlotIds: (number | null)[];
  updatedShuffledSlotIds: (number | null)[];
  updatedContext: PlaybackContext | null;
  newIndex: number;
  nextIsShuffle: boolean;
  initialTimeSec: number;
  shouldResetNextShuffleCycle: boolean;
} {
  let playlist: MusicFileDto[] | undefined;
  let playlistItemIds: number[] | undefined;
  let context: PlaybackContext | null | undefined;
  let targetIndex: number | undefined;
  let preserveShuffle = false;
  let shuffleOption: boolean | undefined;
  let initialTimeSec = 0;

  if (Array.isArray(playlistOrOptions)) {
    playlist = playlistOrOptions;
  } else if (playlistOrOptions) {
    playlist = playlistOrOptions.playlist;
    playlistItemIds = playlistOrOptions.playlistItemIds;
    context = playlistOrOptions.context;
    targetIndex = playlistOrOptions.targetIndex;
    preserveShuffle = playlistOrOptions.preserveShuffle ?? false;
    shuffleOption = playlistOrOptions.shuffle;
    if (
      typeof playlistOrOptions.initialTimeSec === 'number' &&
      playlistOrOptions.initialTimeSec > 0
    ) {
      initialTimeSec = playlistOrOptions.initialTimeSec;
    }
  }

  let updatedQueue = state.queue;
  let updatedShuffledQueue = state.shuffledQueue;
  let updatedQueueSlotIds = state.queueSlotIds;
  let updatedShuffledSlotIds = state.shuffledSlotIds;
  let updatedContext = state.playbackContext;
  const nextIsShuffle = shuffleOption !== undefined ? shuffleOption : state.isShuffle;
  let newIndex = targetIndex ?? -1;

  const isNewPlaylist = Boolean(playlist && playlist.length > 0);
  const shouldResetNextShuffleCycle = isNewPlaylist || !preserveShuffle;

  if (isNewPlaylist && playlist) {
    updatedQueue = [...playlist];
    updatedQueueSlotIds =
      playlistItemIds && playlistItemIds.length === playlist.length
        ? [...playlistItemIds]
        : playlist.map(() => null);
    updatedContext = context ?? null;

    if (newIndex === -1) {
      const idx = updatedQueue.findIndex((t) => t.id === track.id);
      newIndex = idx !== -1 ? idx : 0;
    } else {
      newIndex = Math.min(Math.max(0, newIndex), updatedQueue.length - 1);
    }

    if (nextIsShuffle) {
      const otherIndices = updatedQueue.map((_, idx) => idx).filter((idx) => idx !== newIndex);
      const shuffledIndices = [newIndex, ...fisherYatesShuffle(otherIndices)];
      updatedShuffledQueue = shuffledIndices.map((idx) => updatedQueue[idx]);
      updatedShuffledSlotIds = shuffledIndices.map((idx) => updatedQueueSlotIds[idx] ?? null);
      newIndex = 0;
    } else {
      updatedShuffledQueue = [];
      updatedShuffledSlotIds = [];
    }
  } else if (nextIsShuffle) {
    if (!preserveShuffle) {
      let targetIdx = updatedQueue.findIndex((t) => t.id === track.id);
      if (targetIdx === -1) {
        updatedQueue = [...updatedQueue, track];
        updatedQueueSlotIds = [...updatedQueueSlotIds, null];
        targetIdx = updatedQueue.length - 1;
      }
      const otherIndices = updatedQueue.map((_, idx) => idx).filter((idx) => idx !== targetIdx);
      const shuffledIndices = [targetIdx, ...fisherYatesShuffle(otherIndices)];
      updatedShuffledQueue = shuffledIndices.map((idx) => updatedQueue[idx]);
      updatedShuffledSlotIds = shuffledIndices.map((idx) => updatedQueueSlotIds[idx] ?? null);
      newIndex = 0;
    } else if (newIndex === -1) {
      const foundIdx = updatedShuffledQueue.findIndex((t) => t.id === track.id);
      newIndex = foundIdx !== -1 ? foundIdx : 0;
    }
  } else if (newIndex === -1) {
    const foundIdx = updatedQueue.findIndex((t) => t.id === track.id);
    if (foundIdx !== -1) {
      newIndex = foundIdx;
    } else {
      updatedQueue = [...updatedQueue, track];
      updatedQueueSlotIds = [...updatedQueueSlotIds, null];
      newIndex = updatedQueue.length - 1;
    }
  }

  return {
    updatedQueue,
    updatedShuffledQueue,
    updatedQueueSlotIds,
    updatedShuffledSlotIds,
    updatedContext,
    newIndex,
    nextIsShuffle,
    initialTimeSec,
    shouldResetNextShuffleCycle,
  };
}

export function computeToggledShuffleState(
  state: Pick<
    PlayerState,
    'isShuffle' | 'queue' | 'queueSlotIds' | 'shuffledSlotIds' | 'queueIndex' | 'currentTrack'
  >,
): Pick<PlayerState, 'isShuffle' | 'shuffledQueue' | 'shuffledSlotIds' | 'queueIndex'> {
  const { isShuffle, queue, queueSlotIds, shuffledSlotIds, queueIndex, currentTrack } = state;
  const nextShuffle = !isShuffle;

  if (nextShuffle) {
    if (queue.length > 0 && currentTrack) {
      const validCurrentIdx =
        queueIndex >= 0 && queueIndex < queue.length && queue[queueIndex]?.id === currentTrack.id
          ? queueIndex
          : queue.findIndex((t) => t.id === currentTrack.id);
      if (validCurrentIdx !== -1) {
        const otherIndices = queue.map((_, idx) => idx).filter((idx) => idx !== validCurrentIdx);
        const shuffledIndices = [validCurrentIdx, ...fisherYatesShuffle(otherIndices)];
        return {
          isShuffle: true,
          shuffledQueue: shuffledIndices.map((idx) => queue[idx]),
          shuffledSlotIds: shuffledIndices.map((idx) => queueSlotIds[idx] ?? null),
          queueIndex: 0,
        };
      }
      const shuffledIndices = fisherYatesShuffle(queue.map((_, idx) => idx));
      return {
        isShuffle: true,
        shuffledQueue: [currentTrack, ...shuffledIndices.map((idx) => queue[idx])],
        shuffledSlotIds: [null, ...shuffledIndices.map((idx) => queueSlotIds[idx] ?? null)],
        queueIndex: 0,
      };
    }

    const shuffledIndices = fisherYatesShuffle(queue.map((_, idx) => idx));
    return {
      isShuffle: true,
      shuffledQueue: shuffledIndices.map((idx) => queue[idx]),
      shuffledSlotIds: shuffledIndices.map((idx) => queueSlotIds[idx] ?? null),
      queueIndex: 0,
    };
  }

  let originalIdx = 0;
  const activeSlotId = shuffledSlotIds[queueIndex];
  if (activeSlotId != null) {
    const slotIdx = queueSlotIds.indexOf(activeSlotId);
    if (slotIdx !== -1) {
      originalIdx = slotIdx;
    }
  } else if (currentTrack) {
    const found = queue.findIndex((t) => t.id === currentTrack.id);
    if (found !== -1) {
      originalIdx = found;
    }
  }

  return {
    isShuffle: false,
    shuffledQueue: [],
    shuffledSlotIds: [],
    queueIndex: originalIdx,
  };
}

export function computeRemovedFromQueueState(
  prev: PlayerState,
  index: number,
): { update: Partial<PlayerState>; removedCurrentTrack: boolean } | null {
  const isShuffleActive = prev.isShuffle && prev.shuffledQueue.length > 0;
  const activeQueue = isShuffleActive ? prev.shuffledQueue : prev.queue;
  const trackToRemove = activeQueue[index];
  if (!trackToRemove) {
    return null;
  }

  const isCurrentPlaying = index === prev.queueIndex;

  let nextQueue: MusicFileDto[];
  let nextShuffled: MusicFileDto[];
  let nextQueueSlotIds: (number | null)[];
  let nextShuffledSlotIds: (number | null)[];

  if (isShuffleActive) {
    const removedSlotId = prev.shuffledSlotIds[index] ?? null;
    nextShuffled = prev.shuffledQueue.filter((_, i) => i !== index);
    nextShuffledSlotIds = prev.shuffledSlotIds.filter((_, i) => i !== index);

    const removeQueueIdx =
      removedSlotId != null
        ? prev.queueSlotIds.indexOf(removedSlotId)
        : prev.queue.findIndex((t) => t.id === trackToRemove.id);
    nextQueue =
      removeQueueIdx !== -1 ? prev.queue.filter((_, i) => i !== removeQueueIdx) : prev.queue;
    nextQueueSlotIds =
      removeQueueIdx !== -1
        ? prev.queueSlotIds.filter((_, i) => i !== removeQueueIdx)
        : prev.queueSlotIds;
  } else {
    nextQueue = prev.queue.filter((_, i) => i !== index);
    nextQueueSlotIds = prev.queueSlotIds.filter((_, i) => i !== index);
    nextShuffled = prev.shuffledQueue;
    nextShuffledSlotIds = prev.shuffledSlotIds;
  }

  const currentList = isShuffleActive ? nextShuffled : nextQueue;
  let nextIdx = prev.queueIndex;
  if (index < prev.queueIndex) {
    nextIdx -= 1;
  } else if (index === prev.queueIndex && nextIdx >= currentList.length) {
    nextIdx = Math.max(0, currentList.length - 1);
  }

  if (isCurrentPlaying) {
    return {
      removedCurrentTrack: true,
      update: {
        currentTrack: null,
        streamUrl: null,
        queue: nextQueue,
        shuffledQueue: nextShuffled,
        queueSlotIds: nextQueueSlotIds,
        shuffledSlotIds: nextShuffledSlotIds,
        queueIndex: -1,
        isPlaying: false,
        isLoading: false,
        currentTime: 0,
        duration: 0,
      },
    };
  }

  return {
    removedCurrentTrack: false,
    update: {
      queue: nextQueue,
      shuffledQueue: nextShuffled,
      queueSlotIds: nextQueueSlotIds,
      shuffledSlotIds: nextShuffledSlotIds,
      queueIndex: nextIdx,
    },
  };
}

export function computeReorderedQueueState(
  prev: PlayerState,
  fromIndex: number,
  toIndex: number,
): Partial<PlayerState> | null {
  const isShuffleActive = prev.isShuffle && prev.shuffledQueue.length > 0;
  const activeList = isShuffleActive ? [...prev.shuffledQueue] : [...prev.queue];
  const activeSlots = isShuffleActive ? [...prev.shuffledSlotIds] : [...prev.queueSlotIds];

  if (
    fromIndex < 0 ||
    fromIndex >= activeList.length ||
    toIndex < 0 ||
    toIndex >= activeList.length ||
    fromIndex === toIndex
  ) {
    return null;
  }

  const [movedItem] = activeList.splice(fromIndex, 1);
  activeList.splice(toIndex, 0, movedItem);

  const [movedSlot] = activeSlots.splice(fromIndex, 1);
  activeSlots.splice(toIndex, 0, movedSlot ?? null);

  // Keep queueIndex synchronized with the moved slot (safe for duplicate track IDs)
  let nextQueueIndex = prev.queueIndex;
  if (prev.queueIndex === fromIndex) {
    nextQueueIndex = toIndex;
  } else if (fromIndex < prev.queueIndex && toIndex >= prev.queueIndex) {
    nextQueueIndex = prev.queueIndex - 1;
  } else if (fromIndex > prev.queueIndex && toIndex <= prev.queueIndex) {
    nextQueueIndex = prev.queueIndex + 1;
  }

  if (isShuffleActive) {
    return {
      shuffledQueue: activeList,
      shuffledSlotIds: activeSlots,
      queueIndex: nextQueueIndex,
    };
  }

  return {
    queue: activeList,
    queueSlotIds: activeSlots,
    queueIndex: nextQueueIndex,
  };
}

export function mapTrackAcrossQueues(tracks: MusicFileDto[], track: MusicFileDto): MusicFileDto[] {
  return tracks.map((t) => (t.id === track.id ? { ...t, ...track } : t));
}

export function computeReplacedQueueKeepingCurrent(
  state: Pick<PlayerState, 'currentTrack' | 'shuffledQueue' | 'queueIndex' | 'isShuffle'>,
  fullTracks: MusicFileDto[],
  expectedCurrentTrackId: number,
): Partial<PlayerState> | null {
  if (
    !state.currentTrack ||
    state.currentTrack.id !== expectedCurrentTrackId ||
    fullTracks.length === 0
  ) {
    return null;
  }

  const fullIndex = fullTracks.findIndex((t) => t.id === expectedCurrentTrackId);
  if (fullIndex === -1) {
    return null;
  }

  const updatedQueue = [...fullTracks];
  const updatedQueueSlotIds = fullTracks.map(() => null);

  if (!state.isShuffle) {
    return {
      queue: updatedQueue,
      queueSlotIds: updatedQueueSlotIds,
      shuffledQueue: [],
      shuffledSlotIds: [],
      queueIndex: fullIndex,
    };
  }

  const safeCurrentIdx = Math.max(0, state.queueIndex);
  const existingPrefix =
    state.shuffledQueue.length > 0
      ? state.shuffledQueue.slice(0, safeCurrentIdx + 1)
      : [state.currentTrack];
  const prefixIds = new Set(existingPrefix.map((t) => t.id));
  const remainingTracks = fullTracks.filter((t) => !prefixIds.has(t.id));
  const updatedShuffledQueue = [...existingPrefix, ...fisherYatesShuffle(remainingTracks)];

  return {
    queue: updatedQueue,
    queueSlotIds: updatedQueueSlotIds,
    shuffledQueue: updatedShuffledQueue,
    shuffledSlotIds: updatedShuffledQueue.map(() => null),
    queueIndex: existingPrefix.length - 1,
  };
}
