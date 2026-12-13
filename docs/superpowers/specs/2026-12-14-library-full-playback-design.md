# Full-Library Playback with Infinite Scroll Design

- **Date:** 2026-12-14
- **Branch / Worktree:** `feat/library-full-playback` (`/host-home/projects/Musichub-worktrees/feat-library-full-playback`)
- **Status:** Approved (Implementing)

---

## 1. Overview

After switching `LibraryPage` to infinite scroll (`pageSize = 50`), `tracks` only holds the pages loaded into the DOM so far. Consequently, when `hasNextPage === true`:
- **Play All** (`handlePlayAll`), **Shuffle Play** (`handleShufflePlay`), and **Row Play** (`handlePlay`) only enqueue the currently loaded subset of tracks instead of all matching tracks in the user's library (or current search result).

This change ensures all playback actions on `LibraryPage` operate over the complete matching track list while keeping the infinite-scroll table lightweight and preserving instant audio start on user interaction.

---

## 2. Goals & Non-Goals

### Goals
- Provide a single non-paginated backend endpoint `GET /api/music-files/all` supporting optional `search` and `sort` with the same Korean-priority ordering and `includeLyrics = false` projection as `GET /api/music-files`.
- Keep `LibraryPage` infinite-scroll rendering untouched (do not force-load all pages into the table DOM).
- Start **Play All** and **Row Play** immediately using already-loaded tracks, then expand the player queue in the background without interrupting playback.
- Make **Shuffle Play** pick uniformly across all matching tracks (awaiting cached/fetched `/all` tracks while preserving synchronous audio unlock and showing a loading indicator on the button).
- Guard against stale async completions when the user changes search query or triggers another playback action mid-flight.

### Non-Goals
- Changing **Select All** (`toggleSelectAll` / `Ctrl+A`) scope: selection stays scoped to loaded rows to prevent accidental bulk deletion of unviewed items.
- Adding a hard cap or server-side queue pagination in `PlaybackService`.

---

## 3. Architecture & Changes

### 3.1 Backend (`MusicFileRepository`, `MusicFileService`, `MusicFileController`)
- Add non-paginated queries returning `List<MusicFile>` (no `COUNT(*)` query) for Korean-priority sorting and optional `search` filtering.
- Add `MusicFileService.listAllMusicFiles(userId: Long, sort: Sort, search: String? = null): List<MusicFile>`.
- Expose `@GetMapping("/all")` on `MusicFileController` returning `ResponseEntity<List<MusicFileDto>>` (`includeLyrics = false`).

### 3.2 Frontend Data Layer (`musicApi.ts`, `useInfiniteMusicFiles.ts`)
- Add `musicApi.listAllMusicFiles(sort = 'title,asc', search?: string)`.
- Add `ensureAllTracks()` to `useInfiniteMusicFiles`:
  - Returns `tracks` directly with zero network calls when `!hasNextPage`.
  - Otherwise fetches and caches `['music-files', 'all', normalizedSearch]` via `queryClient.ensureQueryData`, which is automatically invalidated by existing `invalidateQueries({ queryKey: ['music-files'] })` calls.

### 3.3 Player Queue Expansion (`queueDomain.ts`, `types.ts`, `playerStore.ts`)
- Add `computeReplacedQueueKeepingCurrent` in `queueDomain.ts`:
  - Verifies `currentTrack?.id === expectedCurrentTrackId` and locates `expectedCurrentTrackId` in `fullTracks`.
  - In sequential mode, replaces `queue` with `fullTracks` and updates `queueIndex` to the track's full-list index.
  - In shuffle mode, preserves the already-played prefix of `shuffledQueue` up to `queueIndex` and appends a Fisher-Yates-shuffled tail of remaining tracks from `fullTracks`.
- Expose `unlockAudio()` and `replaceQueueKeepingCurrent(tracks, expectedCurrentTrackId)` on `usePlayerStore`, triggering `playbackSync.scheduleSync()` and `syncStandbyToNextTrack()`.

### 3.4 Library UI (`LibraryPage.tsx`, `TrackTable.tsx`)
- Track a monotonic `playbackRequestSeqRef` in `LibraryPage` so overlapping clicks or search changes cancel stale queue updates / pending shuffle playback.
- `handlePlay(track)` & `handlePlayAll()`: call `playTrack(...)` synchronously with loaded `tracks`, then if `hasNextPage` call `ensureAllTracks()` and `replaceQueueKeepingCurrent(...)`.
- `handleShufflePlay()`: if `!hasNextPage`, play immediately; otherwise call `unlockAudio()`, set `isPreparingShufflePlay`, await `ensureAllTracks()`, and start shuffle playback across the full list (with toast fallback on error).
- Pass `isShuffleLoading={isPreparingShufflePlay}` to `TrackTable` so the shuffle button displays a spinner and avoids duplicate clicks while loading.
