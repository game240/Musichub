# Design: Background Playback Continuity & Dual-Audio Preloading

- **Date:** 2026-12-06
- **Status:** Proposed
- **Target Components:**
  - Frontend: `frontend/src/stores/playerStore.ts` (and extracted audio engine helper `frontend/src/stores/playerAudioEngine.ts`)

---

## 1. Background & Problem Statement

Users experience background playback cut-offs on mobile devices when returning to the home screen (browser app moves to background, `document.visibilityState === 'hidden'`):
- Turning off the screen while keeping the tab active or placing another app over it usually continues playback.
- Returning to the mobile home screen allows the currently playing track to finish, **but playback stops at track transition instead of advancing to the next track.**

### Root Causes Found in `frontend/src/stores/playerStore.ts`

1. **Single `<audio>` Element + URL-Only Prefetch**:
   - `playerStore.ts` uses a single `const audioElement = new Audio()` instance.
   - `prefetchTrack()` only fetches the Presigned URL string (`musicApi.getPlayUrl`) into `streamUrlCache`; it does **not** preload or buffer the next track's audio bytes.
   - On `ended`, assigning `audioElement.src = cached.playUrl` tears down the active media pipeline and starts a new HTTP request + decode from Cloudflare R2 while the browser is backgrounded. During this silent gap, mobile OS/browsers (iOS WebKit, Android Chrome/OEM battery savers) see zero active audio output, freeze JS/network execution, or reject the unbuffered background `play()` call (`NotAllowedError`).
2. **Slow Path Calls `audioElement.pause()` Before `await`**:
   - When `streamUrlCache` misses or expires, `playTrack` calls `audioElement.pause()` before `await getCachedOrFetchPlayUrl(track.id)`. Calling `pause()` explicitly releases the OS audio session in the background, causing subsequent `play()` calls after `await` to fail.
3. **Cache Misses Triggered in Background & Edge Cases**:
   - `prefetchNextTrack()` is only triggered inside `timeupdate` (at 6s and `<= 15s` remaining). Mobile browsers throttle or suspend `timeupdate` in hidden tabs, causing long tracks (>10 min cache TTL) or failed initial prefetches (`hasPrefetchedForCurrentTrack = true` set before promise resolution) to miss the refresh window.
   - `repeatMode === 'ALL'` + `isShuffle === true` on the last track: `prefetchNextTrackFromState()` prefetches `activeQueue[0]`, but `playNext()` reshuffles `activeQueue` at the end of the track and plays `reShuffled[0]` (guaranteed cache miss).
   - Fast-path `play()` failures delete the cache and fall back to Slow Path (`pause()` + `await`).
4. **Spurious `MediaSession` `'paused'` State During Track Transition**:
   - During Slow Path or `ended` handover, `pause` events call `syncMediaSessionPlaybackState(false)` (`navigator.mediaSession.playbackState = 'paused'`), signaling to the OS media controller that playback paused mid-transition.
5. **iOS Safari Second-Element User Activation Requirement**:
   - Introducing a second `<audio>` element for preloading requires both elements to be unlocked within a synchronous user-gesture call stack (`playTrack` / `togglePlay` / `resume`), otherwise iOS Safari rejects `.play()` on the standby element in the background.

---

## 2. Goals & Non-Goals

### Goals
- **G-1 (Zero-Gap Background Handover)**: Preload the next track's media buffer into a standby `<audio>` element ahead of track end so `ended` switches to the standby element and calls `.play()` synchronously without network wait.
- **G-2 (iOS & Android Compatibility)**: Unlock both `<audio>` elements on initial user playback gesture and maintain `navigator.mediaSession.playbackState = 'playing'` seamlessly across track transitions.
- **G-3 (Eliminate Predictable Cache/Preload Misses)**:
  - Preload eagerly on `visibilitychange` (`hidden`) while playing, on `playing` / `timeupdate`, and on queue/mode mutations.
  - Retry failed prefetches instead of locking out retries for the entire track.
  - Pre-compute the next shuffle cycle when `isShuffle && repeatMode === 'ALL'` reaches the last track so preloading targets the exact next track.
- **G-4 (Preserve Existing Foreground Behavior & Public Store API)**:
  - Manual user skips from the UI still stop previous audio immediately (`FR-1` from `2026-11-21-audio-player-seamless-transition-design.md`).
  - Auto-advance (`ended`) never calls `pause()` before fallback fetching.
  - Keep `usePlayerStore`'s `PlayerState` interface unchanged.

### Non-Goals
- Converting the frontend into a PWA with Service Worker offline audio caching.
- Modifying backend R2 presigning or `MusicFileService.getStreamingUrl` API contracts.

---

## 3. Architecture & Technical Design

### 3.1 Extract Dual-Audio Engine (`frontend/src/stores/playerAudioEngine.ts`)

Encapsulate the dual `HTMLAudioElement` pool `[audioA, audioB]` and standby preloading lifecycle in a dedicated module used by `playerStore.ts`:

- **Pool & Roles**:
  - Two `HTMLAudioElement` instances (`elements: [HTMLAudioElement, HTMLAudioElement]`).
  - `activeIndex: 0 | 1` (starts at `0`), `standbyIndex: 0 | 1` (`1 - activeIndex`).
  - Both start with `preload = 'none'` and synchronized `volume` / `muted` state.
- **User Gesture Unlock**:
  - Track `unlocked: [boolean, boolean]`.
  - Provide `unlockStandbyIfNeeded()`, invoked synchronously at the entry of user-initiated `playTrack` (when `!isAutoAdvance`), `togglePlay` (when starting playback), and `resume`.
  - If `!unlocked[standbyIndex]` and standby currently holds no active preload (`standbyTrackId === null`), temporarily assign a minimal silent WAV data URI (`SILENT_WAV_DATA_URI`), mute standby, call `play()` then immediately `pause()`, reset `src`, restore `muted`/`volume`, and mark `unlocked[standbyIndex] = true`.
- **Event Listener Isolation**:
  - Bind DOM listeners once to both elements with `(index)` guard:
    - If `index === activeIndex`: forward `timeupdate`, `durationchange`, `loadedmetadata`, `waiting`, `playing`, `play`, `pause`, `seeked`, `ended`, `error` to the store callbacks.
    - If `index === standbyIndex`: only update standby status (`'loading' | 'ready' | 'error'`) on `canplay` / `canplaythrough` / `error` without mutating UI or `MediaSession`.

### 3.2 Media Preloading Lifecycle (URL + Audio Buffer)

- **`preloadNextTrack(nextTrack)`**:
  1. Check if standby already targets `nextTrack.id`, is not `'error'`, and its URL age is within `STREAM_URL_CACHE_TTL_MS` (8–10 minutes). If so, skip redundant work.
  2. Fetch `{ playUrl, durationMs }` via `getCachedOrFetchPlayUrl(nextTrack.id)` and prefetch artwork into `artworkUrlCache`.
  3. Verify `nextTrack.id` is still the expected next track (guard against concurrent queue edits/skips).
  4. Configure standby: `standby.preload = 'auto'`, `standby.src = playUrl`, `standby.currentTime = 0`, `standby.load()`. Track `standbyTrackId`, `standbyPlayUrl`, `standbyDurationMs`, `standbyLoadedAt`, and `standbyStatus`.
- **Preload Triggers**:
  - `timeupdate`:
    - Once current track has played `>= 3s` (or `>= 1.5s` for tracks `< 10s`), trigger preload. Do **not** mark prefetch as permanently done until the URL + standby assignment succeeds (allow retry on transient failure with a short cooldown, e.g., 5s).
    - Within the last `20s` of the track (`dur - currentPos <= 20`), ensure standby is loaded and refresh if `standbyLoadedAt` has expired.
  - `visibilitychange` (`document.visibilityState === 'hidden'`):
    - If `isPlaying` is true, immediately invoke `ensureNextTrackPreloaded()` so R2 media buffering starts before the OS throttles background network/timers.
  - Queue / Playback Mode Mutations:
    - Call `syncStandbyToNextTrack()` on `toggleRepeat`, `toggleShuffle`, `addToQueue`, `addTracksToQueue`, `removeFromQueue`, `reorderQueue`, and `invalidateTrackAudio`. If the expected next track changed or was invalidated, reset standby and preload the new next track.

### 3.3 Zero-Gap Handover on `ended` & `isAutoAdvance` Flag

Extend `PlayTrackOptions` internally with `isAutoAdvance?: boolean` (default `false`):

1. **Deterministic Next Track Resolution (Shuffle + Repeat ALL)**:
   - Store `pendingNextShuffleCycle: { queue: MusicFileDto[]; slotIds: (number | null)[] } | null` in `playerStore`.
   - Whenever `isShuffle && repeatMode === 'ALL'` and `queueIndex === activeQueue.length - 1`, pre-compute `pendingNextShuffleCycle` (using `fisherYatesShuffle`) as soon as that last track is active or preloaded.
   - Both `getNextTrackCandidate()` (for preloading) and `playNext()` consume `pendingNextShuffleCycle[0]` and promote `pendingNextShuffleCycle` on wrap-around. Clear `pendingNextShuffleCycle` whenever `queue`, `shuffledQueue`, `isShuffle`, or `repeatMode` changes.
2. **Preloaded Standby Swap (`isAutoAdvance: true`)**:
   - When `playTrack` runs with `isAutoAdvance: true` and standby already matches `track.id` with a valid `src` and `standbyStatus !== 'error'`:
     - Set `isTransitioningTrack = true`.
     - Swap `activeIndex` to `standbyIndex` in `playerAudioEngine`.
     - Sync `volume` / `muted`, update store metadata (`currentTrack`, `streamUrl`, `duration`, `currentTime: 0`, `isLoading: newActive.readyState < 3`), and update `MediaSession` metadata.
     - Synchronously call `newActive.play()` inside the `ended` stack without calling `pause()` on `newActive`.
     - Clear `src` on the old (already ended) audio element (`oldAudio.removeAttribute('src'); oldAudio.load()`) after starting `newActive.play()`, then clear `isTransitioningTrack` when `playing` or `error` fires.
3. **Auto-Advance Slow Path Fallback (`isAutoAdvance: true`, standby not ready)**:
   - Do **not** call `activeAudio.pause()` before `await getCachedOrFetchPlayUrl(track.id)`.
   - Keep `isTransitioningTrack = true` across the async URL fetch so `MediaSession.playbackState` stays `'playing'`.
   - Suppress `syncMediaSessionPlaybackState(false)` inside the `pause` listener whenever `isTransitioningTrack` is true (or `audio.ended` is true).
4. **Manual Skip (`isAutoAdvance: false`)**:
   - Preserve immediate `pauseActiveAudio()` before network wait so the user never hears the old track while loading a manually selected track.

### 3.4 Optional Contingency (Phase 2 if Needed)

If real-device testing on aggressive Android OEM battery savers or strict iOS versions still suspends the tab during a Slow Path network fallback, add a lightweight silent WAV loop bridge strictly bounded to `isTransitioningTrack && document.visibilityState === 'hidden'`, stopped immediately on `playing` or `error`.

---

## 4. Verification Plan

1. **Static Checks & Build**:
   - `pnpm --dir frontend exec tsc --noEmit`
   - `pnpm --dir frontend run lint`
   - `pnpm --dir frontend run format:check`
   - `pnpm --dir frontend run build`
2. **Manual / Device Behavioral Verification**:
   - **Home-Screen Background Handover (Mobile)**: Play a queue of 3+ short tracks, press Home button to background the browser, verify tracks 1 -> 2 -> 3 advance automatically with lockscreen metadata & position state updating.
   - **Shuffle + Repeat ALL Boundary**: Play to the last track of a shuffled queue with `repeatMode === 'ALL'`, background to home screen, verify seamless transition into the next shuffled cycle.
   - **Long Track / Background `timeupdate` Throttling**: Verify preload triggers immediately on `visibilitychange` (`hidden`) and retries if an earlier prefetch failed.
   - **Manual Rapid Skip (Foreground)**: Rapidly click Next 3-4 times; verify previous audio stops immediately, no `AbortError` halt occurs, and standby resets cleanly to the new next track.
   - **Queue Mutation Cleanup**: Remove/reorder/invalidate the queued next track while playing; verify standby invalidates and preloads the updated next track.
