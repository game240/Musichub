# Implementation Plan: Background Playback Continuity & Dual-Audio Preloading

- **Date:** 2026-12-06
- **Spec:** [docs/superpowers/specs/2026-12-06-background-playback-continuity-design.md](file:///c:/vscode/Musichub/docs/superpowers/specs/2026-12-06-background-playback-continuity-design.md)
- **Status:** Implemented (Pending Manual Device Verification)
- **Branch:** `feat/background-playback-continuity` (cut from `dev`)

---

## 1. Execution Strategy & Rules

1. **Rule Compliance**:
   - Wait for user approval of the design/plan before modifying application source files (`AGENTS.md`).
   - Follow `docs/frontend-verification-guide.md`: mandatory `{ }` braces on all control statements, Prettier formatting (`pnpm --dir frontend run format:check`), ESLint (`pnpm --dir frontend run lint`), and TypeScript build (`pnpm --dir frontend run build`).
   - Do not commit, merge, or push without explicit user approval and proposed commit message.
2. **Scope**:
   - Create `frontend/src/stores/playerAudioEngine.ts` to manage the dual `<audio>` pool, iOS user-gesture unlock, active/standby listener isolation, and standby media preloading.
   - Refactor `frontend/src/stores/playerStore.ts` to use `playerAudioEngine`, deterministic shuffle cycle lookahead, `isAutoAdvance` / `isTransitioningTrack` handling, retry-safe prefetching, and eager `visibilitychange` (`hidden`) preloading.
   - Keep `PlayerState` public API and all UI callers (`GlobalPlayer.tsx`, `HomePage.tsx`, `LibraryPage.tsx`, `PlaylistDetailPage.tsx`, etc.) unchanged.

---

## 2. Step-by-Step Milestones

### Milestone 1: Create Branch & Dual-Audio Engine (`playerAudioEngine.ts`)
- [ ] Cut feature branch `feat/background-playback-continuity` from `dev` (blocked by sandbox `.git` write restriction; changes applied to current working tree).
- [x] Create `frontend/src/stores/playerAudioEngine.ts`:
  - Initialize two `HTMLAudioElement` instances (`[audio0, audio1]`) with `activeIndex: 0 | 1`, `preload = 'none'`, and synchronized volume/mute.
  - Implement `unlockStandbyAudio()` using a silent WAV data URI inside synchronous user-gesture call paths so iOS Safari allows background `.play()` on the standby element.
  - Bind event listeners to both elements guarded by `index === activeIndex` for active playback callbacks and `index === standbyIndex` for standby readiness tracking (`'idle' | 'loading' | 'ready' | 'error'`).
  - Expose clean helpers: `getActiveAudio()`, `getStandbyState()`, `preloadStandby(...)`, `clearStandby()`, `swapToStandby()`, `setVolume(...)`, `setMuted(...)`, and `setTransitioning(boolean)`.

### Milestone 2: Deterministic Next-Track Resolution & Retry-Safe Preload
- [x] Update `frontend/src/stores/playerStore.ts`:
  - Add `pendingNextShuffleCycle` (and slot IDs) to pre-compute the next shuffled order when `isShuffle && repeatMode === 'ALL'` reaches the final track.
  - Extract `resolveNextTrackCandidate()` shared by both `ensureNextTrackPreloaded()` and `advanceToNextTrack()` so preloading always targets the exact next track.
  - Clear/refresh `pendingNextShuffleCycle` and standby preload whenever queue or mode changes (`toggleRepeat`, `toggleShuffle`, `addToQueue`, `addTracksToQueue`, `removeFromQueue`, `reorderQueue`, `invalidateTrackAudio`).
  - Fix prefetch retry behavior: track in-flight request (`preloadInFlightTrackId`) + cooldown (`PRELOAD_RETRY_COOLDOWN_MS`) instead of locking out retries on error.
  - Trigger `ensureNextTrackPreloaded()` in `timeupdate` (early buffer + end-of-track refresh), in `playing` when `document.visibilityState === 'hidden'`, and immediately on `document.visibilityState === 'hidden'` while `isPlaying` is true.

### Milestone 3: Zero-Gap `ended` Handover & `MediaSession` State Stability
- [x] Update `executePlayTrack` and `advanceToNextTrack` in `frontend/src/stores/playerStore.ts`:
  - Pass internal `isAutoAdvance` boolean so automatic `ended` transitions do not call `pause()` prematurely.
  - When standby holds the matching track (not in `'error'` state), call `swapToStandby()` and `activeAudio.play()` synchronously without pausing first, then reset the previous element.
  - When `isAutoAdvance` is true and standby is not ready (Slow Path fallback), skip `pause()` before `await getCachedOrFetchPlayUrl(track.id)` and keep `transitioning = true`.
  - Guard `onPause` listener so `audioEngine.isTransitioning()` or `audio.ended` does not emit `syncMediaSessionPlaybackState(false)`.
  - Preserve immediate `pauseActive()` / `stopActive()` on manual track changes (`isAutoAdvance: false`).
  - Call `unlockStandbyAudio()` synchronously at the start of user-initiated `playTrack`, `togglePlay`, and `resume`.

### Milestone 4: Verification
- [x] Run `pnpm --dir frontend exec tsc --noEmit`.
- [x] Run `pnpm --dir frontend run lint`.
- [x] Run `pnpm --dir frontend exec prettier --check src/stores/playerStore.ts src/stores/playerAudioEngine.ts`.
- [x] Run `pnpm --dir frontend run build`.
- [ ] Perform manual verification across mobile home-screen background transition, shuffle+repeat boundary, queue edits, and rapid foreground skipping.
