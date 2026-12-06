# Initial Load Data & Query Optimization Design

- **Date:** 2026-12-06
- **Branch / Worktree:** `feat/initial-load-optimization` (`C:\vscode\Musichub-worktrees\feat-initial-load-optimization`)
- **Status:** Draft (Pending Approval)

---

## 1. Overview

After optimizing client bundle splitting, lazy audio preloading, and app-shell skeletons, four data-volume bottlenecks remain on initial authenticated entry (especially as a user's library, lyrics, playlists, and playback queue grow):

1. **Home page over-fetching & `lyrics` serialization**: `HomePage` fetches `GET /api/music-files?page=0&size=100` only to read `tracks.length` (which also silently caps at 100) and up to 3 artwork URLs. Furthermore, `MusicFileDto` includes the full `TEXT` `lyrics` column on every list, recently-played, playlist-detail, and playback-state response.
2. **Duplicate track serialization in `GET /api/users/me/playback`**: `PlaybackService.getPlaybackState()` expands `queueTrackIds` and `shuffledTrackIds` into two full `List<MusicFileDto>` arrays. When shuffle is enabled on a large queue, every track DTO (including `lyrics` and presigned artwork URLs) is serialized twice.
3. **Full entity loading & unused presigning in `GET /api/playlists`**: `PlaylistService.listPlaylists()` runs `JOIN FETCH pi.musicFile` across every item in all user playlists to compute `trackCount` and `totalDurationMs` in JVM memory, and generates up to 4 presigned artwork URLs per playlist that `PlaylistCoverArt.tsx` does not render.
4. **Missing partial indexes for cold-start queries**: `RecentlyPlayedService.getRecentlyPlayed()` queries `last_played_at DESC` on cache miss without an index, and `HomePage` artwork summary lookup lacks a partial index filtering `artwork_storage_key IS NOT NULL`.

This design addresses all four bottlenecks in order while preserving existing edit/playback behaviors and backward-compatible API contracts where appropriate.

---

## 2. Goals & Non-Goals

### Goals
- Replace `HomePage`'s `listMusicFiles(0, 100)` call with a lightweight `GET /api/music-files/summary` endpoint returning accurate `totalTrackCount` and up to 3 `recentArtworkUrls`.
- Omit `lyrics` from collection/playback DTOs (`listMusicFiles`, `getRecentlyPlayed`, `getPlaylistDetail`, `getPlaybackState`) while loading `lyrics` on demand in `EditMetadataModal` and preserving existing `lyrics` safely in `BatchEditMetadataModal` and `PATCH /api/music-files/{id}`.
- Deduplicate `GET /api/users/me/playback` payload by returning unique tracks keyed/listed once alongside ordered `queueTrackIds` and `shuffledTrackIds`.
- Replace `JOIN FETCH` memory aggregation in `PlaylistService.listPlaylists()` with a SQL `GROUP BY` projection query and skip unused `coverArtworkUrls` presigning in list summaries.
- Add PostgreSQL partial indexes (`V9__add_music_file_initial_load_indexes.sql`) for `recently-played` cold-start queries and recent artwork summary lookups.

### Non-Goals
- Virtualizing `TrackTable` on `/library` (separate UI/UX optimization).
- Changing `MusicFileRepository.findAllByUserIdAndStatusOrderByKoreanPriority` sorting semantics or adding a dedicated denormalized sort-key column in this change.
- Adding a scheduled cleanup job for expired `refresh_token` rows.

---

## 3. Architecture & Changes

### 3.1 Home Summary Endpoint & On-Demand Lyrics

#### 3.1.1 Backend: `LibrarySummaryDto` & `GET /api/music-files/summary`
- **Repository (`MusicFileRepository.kt`)**:
  - Reuse existing `countByUserIdAndStatus(userId: Long, status: MusicFileStatus): Long`.
  - Add a lightweight projection query to fetch only up to 3 storage keys without hydrating `MusicFile` entities or `lyrics`:
    ```kotlin
    @Query(
        """
        SELECT m.artworkStorageKey
        FROM MusicFile m
        WHERE m.user.id = :userId
          AND m.status = :status
          AND m.artworkStorageKey IS NOT NULL
        ORDER BY m.createdAt DESC
        """
    )
    fun findRecentArtworkStorageKeys(
        userId: Long,
        status: MusicFileStatus,
        pageable: Pageable
    ): List<String>
    ```
- **Service (`MusicFileService.kt`) & Controller (`MusicFileController.kt`)**:
  - Add `data class LibrarySummaryDto(val totalTrackCount: Long, val recentArtworkUrls: List<String>)`.
  - `MusicFileService.getLibrarySummary(userId: Long)` queries `countByUserIdAndStatus(userId, ACTIVE)` and `findRecentArtworkStorageKeys(userId, ACTIVE, PageRequest.of(0, 3))`, converting only those 3 keys via `storageService.generatePresignedGetUrl(it)`.
  - Expose `@GetMapping("/summary")` on `/api/music-files`.

#### 3.1.2 Backend: Omit `lyrics` from Collection Responses Safely
- Update `MusicFileDto.from(entity, artworkUrl, includeLyrics: Boolean = true)` and `MusicFileService.toDto(musicFile, includeLyrics: Boolean = true)`:
  - When `includeLyrics = false`, set `lyrics = null`.
  - Set `includeLyrics = false` in:
    - `MusicFileController.listMusicFiles` (`GET /api/music-files`)
    - `RecentlyPlayedService.getRecentlyPlayed` (`GET /api/music-files/recently-played`)
    - `PlaylistService.toDetailDto` (`GET /api/playlists/{id}`)
    - `PlaybackService.getPlaybackState` (`GET /api/users/me/playback`)
  - Keep `includeLyrics = true` in single-item / mutation responses (`GET /api/music-files/{id}`, `PATCH /api/music-files/{id}`, upload/edit-completion responses).
- **Crucial Safety Fix for `PATCH /api/music-files/{id}` (`MusicFileService.kt`)**:
  - Currently `updateMetadata` unconditionally runs `musicFile.lyrics = request.lyrics?.trim()?.takeIf { it.isNotBlank() }` and `rewriteR2Tags` passes `request.lyrics` directly to `metadataWriter.updateTags(...)`.
  - If a caller omits `lyrics` (`request.lyrics == null`), existing lyrics would be erased!
  - Change `updateMetadata` so that:
    - `request.lyrics == null` **preserves** `musicFile.lyrics`.
    - `request.lyrics != null` (including `""`) updates/clears `musicFile.lyrics = request.lyrics.trim().takeIf { it.isNotBlank() }`.
    - `dispatchRewriteR2TagsAfterCommit` receives `request.copy(lyrics = musicFile.lyrics)` so background R2 ID3 tag rewriting also preserves existing lyrics when `request.lyrics` was omitted.

#### 3.1.3 Frontend: `HomePage`, `EditMetadataModal`, `BatchEditMetadataModal`
- **`frontend/src/api/musicApi.ts` & `frontend/src/types/music.ts`**:
  - Add `LibrarySummaryDto` (`totalTrackCount: number; recentArtworkUrls: string[]`) and `musicApi.getSummary()`.
- **`frontend/src/components/pages/home/HomePage.tsx`**:
  - Replace `useQuery({ queryKey: ['music-files'], queryFn: () => musicApi.listMusicFiles(0, 100) })` with `useQuery({ queryKey: ['music-files', 'summary'], queryFn: musicApi.getSummary })`.
  - Pass `summary?.totalTrackCount ?? 0` and `summary?.recentArtworkUrls ?? []` to `VinylCollectionCard`.
  - Keeping the query key prefix `'music-files'` ensures all existing `invalidateQueries({ queryKey: ['music-files'] })` calls (on upload, delete, audio edit, extraction completion) automatically refresh the home summary.
- **`frontend/src/components/organisms/EditMetadataModal.tsx`**:
  - When `track.lyrics === undefined` (i.e. opened from `LibraryPage` or `PlaylistDetailPage` where list DTO omits `lyrics`), fetch `musicApi.getMusicFile(track.id)` via `useQuery({ queryKey: ['music-file', track.id], enabled: isOpen && track.lyrics === undefined })`.
  - Track `hasEditedLyrics` state:
    - While detail is loading (and user hasn't typed in the lyrics field), show a lightweight loading hint or disable the lyrics textarea until hydrated, and if saved before detail loads, omit `lyrics` (`undefined`) from `UpdateMusicMetadataDto` so existing lyrics are never wiped.
    - Once detail arrives (and user hasn't edited it yet), hydrate `lyrics` state with `detail.lyrics || ''`.
- **`frontend/src/components/organisms/BatchEditMetadataModal.tsx`**:
  - Batch metadata edit does not edit lyrics; omit `lyrics` from `UpdateMusicMetadataDto` instead of sending `track.lyrics || ''`, relying on the backend `request.lyrics == null` preservation rule.

---

### 3.2 Playback State Payload Deduplication (`GET /api/users/me/playback`)

#### 3.2.1 Backend (`PlaybackController.kt`, `PlaybackService.kt`)
- Replace duplicate `queue: List<MusicFileDto>` and `shuffledQueue: List<MusicFileDto>` in `PlaybackStateResponse` with a normalized structure:
  ```kotlin
  data class PlaybackStateResponse(
      val currentTrackId: Long?,
      val queueTrackIds: List<Long>,
      val shuffledTrackIds: List<Long>,
      val tracks: List<MusicFileDto>,
      val queueIndex: Int,
      val isShuffle: Boolean,
      val repeatMode: String,
      val currentPositionMs: Long
  )
  ```
- In `PlaybackService.getPlaybackState(userId)`:
  - Query `musicFileRepository.findAllByIdInAndUserIdAndStatus(allTrackIds, userId, ACTIVE)` once.
  - Filter `sessionData.queueTrackIds`, `sessionData.shuffledTrackIds`, and `sessionData.currentTrackId` against `fileMap` so deleted/inactive tracks are excluded (preserving duplicate track IDs in `queueTrackIds`/`shuffledTrackIds` if the same track appears multiple times in a playlist queue).
  - Serialize each distinct active `MusicFile` **once** in `tracks` using `toDto(file, includeLyrics = false)`.
  - For an empty playback state, return `currentTrackId = null`, empty lists, `queueIndex = 0`, `isShuffle = false`, `repeatMode = "OFF"`, `currentPositionMs = 0`.

#### 3.2.2 Frontend (`frontend/src/types/playback.ts`, `frontend/src/stores/playerStore.ts`)
- Update `PlaybackStateDto` to match the normalized response (`currentTrackId`, `queueTrackIds`, `shuffledTrackIds`, `tracks`, `queueIndex`, `isShuffle`, `repeatMode`, `currentPositionMs`).
- In `playerStore.ts` `initPlaybackState(state)`:
  - Build `const trackMap = new Map(state.tracks.map((t) => [t.id, t]));`.
  - Resolve `currentTrack = state.currentTrackId != null ? (trackMap.get(state.currentTrackId) ?? null) : null`.
  - Reconstruct `queue = state.queueTrackIds.map((id) => trackMap.get(id)).filter((t): t is MusicFileDto => Boolean(t))` and `shuffledQueue = state.shuffledTrackIds.map((id) => trackMap.get(id)).filter((t): t is MusicFileDto => Boolean(t))`.
  - Clamp `queueIndex` safely if deleted tracks shifted active queue bounds.

---

### 3.3 Playlist List DB Aggregation (`GET /api/playlists`)

#### 3.3.1 Backend (`PlaylistItemRepository.kt`, `PlaylistService.kt`)
- Add an aggregate projection query in `PlaylistItemRepository`:
  ```kotlin
  interface PlaylistStatsProjection {
      val playlistId: Long
      val trackCount: Long
      val totalDurationMs: Long
  }

  @Query(
      """
      SELECT pi.playlist.id AS playlistId,
             COUNT(pi.id) AS trackCount,
             COALESCE(SUM(mf.durationMs), 0) AS totalDurationMs
      FROM PlaylistItem pi
      JOIN pi.musicFile mf
      WHERE pi.playlist.id IN :playlistIds
        AND mf.status = :status
      GROUP BY pi.playlist.id
      """
  )
  fun aggregateStatsByPlaylistIdsAndStatus(
      playlistIds: Collection<Long>,
      status: MusicFileStatus = MusicFileStatus.ACTIVE
  ): List<PlaylistStatsProjection>
  ```
- Update `PlaylistService.listPlaylists(userId)`:
  - Fetch `playlists = playlistRepository.findAllByUserIdOrderByUpdatedAtDescIdDesc(userId)`.
  - Call `playlistItemRepository.aggregateStatsByPlaylistIdsAndStatus(playlists.map { it.id })` instead of `findAllWithMusicFileByPlaylistIds`.
  - Map each playlist to `PlaylistSummaryDto` with `trackCount`, `totalDurationMs`, and `coverArtworkUrls = emptyList()` (since `PlaylistCoverArt.tsx` does not render `artworkUrls`, avoiding up to 4 presigned S3 URL computations per playlist and eliminating `MusicFile` entity hydration / `lyrics` reads).
- Keep `getPlaylistDetail(userId, playlistId)` returning `PlaylistDetailDto` with `toMusicDto(item.musicFile, includeLyrics = false)` (and `coverArtworkUrls = emptyList()` or preserved if needed; keeping `coverArtworkUrls = emptyList()` in `listPlaylists` and optionally `getPlaylistDetail` avoids unused presigning).

---

### 3.4 PostgreSQL Partial Indexes (`V9__add_music_file_initial_load_indexes.sql`)

Create `backend/src/main/resources/db/migration/V9__add_music_file_initial_load_indexes.sql`:
```sql
-- Accelerates cold-start recently-played queries
CREATE INDEX IF NOT EXISTS idx_music_file_user_recent_played
    ON music_file(user_id, last_played_at DESC)
    WHERE status = 'ACTIVE' AND last_played_at IS NOT NULL;

-- Accelerates home summary top-3 recent artwork key lookups
CREATE INDEX IF NOT EXISTS idx_music_file_user_active_artwork_created
    ON music_file(user_id, created_at DESC)
    WHERE status = 'ACTIVE' AND artwork_storage_key IS NOT NULL;
```
- `idx_music_file_user_recent_played` turns `RecentlyPlayedService.getRecentlyPlayed` on cache miss from a full per-user active sort into an index scan of at most 30 rows.
- `idx_music_file_user_active_artwork_created` enables an index-only/index scan of just 3 rows for `findRecentArtworkStorageKeys` on `HomePage`.

---

## 4. Verification Plan

1. **Backend (`./gradlew test` inside worktree `backend/`)**:
   - Add/update unit tests in `MusicFileServiceUpdateTest` for:
     - `getLibrarySummary` returning exact `totalTrackCount` and up to 3 `recentArtworkUrls`.
     - `updateMetadata` preserving existing `lyrics` when `request.lyrics == null` (including background `rewriteR2Tags`), while clearing when blank string `""` is explicitly passed.
     - `listMusicFiles` omitting `lyrics` (`null`) while `getMusicFile` retains `lyrics`.
   - Update `RecentlyPlayedServiceTest` to verify `lyrics` is omitted (`null`).
   - Update `PlaybackServiceTest` for the normalized `PlaybackStateResponse` (`tracks`, `queueTrackIds`, `shuffledTrackIds`, `currentTrackId`, duplicate ID preservation, deleted track filtering, and `lyrics == null`).
   - Update `PlaylistServiceTest` for `listPlaylists` using `aggregateStatsByPlaylistIdsAndStatus` and `getPlaylistDetail` omitting `lyrics`.
2. **Frontend (`pnpm --dir frontend format:check && pnpm --dir frontend lint && pnpm --dir frontend build` inside worktree)**:
   - Verify TypeScript compilation, ESLint `curly` rules, Prettier formatting, and Vite production build after updating `musicApi`, `HomePage`, `EditMetadataModal`, `BatchEditMetadataModal`, `playback.ts`, and `playerStore.ts`.
