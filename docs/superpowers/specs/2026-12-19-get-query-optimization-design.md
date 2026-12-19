# GET Query & List Loading Optimization Design

- **Date:** 2026-12-19
- **Status:** Proposed
- **Scope:**
  - Backend: `MusicFile.kt`, `MusicFileRepository.kt`, `MusicFileService.kt`, `MusicFileController.kt`, `RecentlyPlayedService.kt`, `PlaylistItemRepository.kt`, `PlaylistService.kt`, `PlaybackService.kt`, Flyway `V12` migration
  - Frontend: `frontend/src/api/musicApi.ts`, `frontend/src/utils/useInfiniteMusicFiles.ts`, `frontend/src/components/pages/player/lyrics/PlayerLyricsOverlay.tsx`

---

## 1. Context & Findings

An audit of all backend `@GetMapping` endpoints and frontend list-loading callers confirmed that traditional N+1 patterns are already eliminated (`PlaylistService.listPlaylists` uses `GROUP BY` aggregation, `PlaylistService.getPlaylistDetail` uses `JOIN FETCH`, `AdminUserService.getUsers` uses `GROUP BY`, `MusicFileDto.artworkUrl` embeds in-memory HMAC presigned URLs, and `spring.jpa.open-in-view: false` prevents accidental lazy loading).

However, four concrete query-cost and payload-efficiency bottlenecks remain—primarily affecting `music_file` list/search endpoints as a user's library scales, plus minor redundant work in metadata suggestions, playlist detail serialization, and lyrics overlay artwork fallback:

1. **Unused `lyrics` (`TEXT`) hydration across list endpoints:** List, queue, recently-played, and playlist-detail queries select full `MusicFile` rows (`SELECT *`) including the `TEXT` `lyrics` column, only to discard it via `includeLyrics = false`.
2. **Repeated table scans in `GET /api/music-files/metadata-suggestions`:** Runs 2–3 separate `SELECT DISTINCT` queries against `music_file` and deduplicates in memory.
3. **Unindexed Korean-priority sorting & substring search:** `findAllByUserIdAndStatusOrderByKoreanPriority` and `searchAllByUserIdAndStatusOrderByKoreanPriority` sort by regex `CASE` + `LOWER(TRIM(COALESCE(title, file_name)))` without a matching index, and `search` scans 4 columns with `STRPOS` twice per page (data query + `countQuery`).
4. **Redundant `COUNT(*)` on infinite-scroll pages `>= 1`:** `useInfiniteMusicFiles` only uses `pages[0].totalElements` for the track count badge, while subsequent pages (`page >= 1`) still trigger full `countQuery` execution.
5. **Minor signing & frontend fallback redundancies:** `PlaylistService.toDetailDto` signs up to 4 cover URLs twice; `PlayerLyricsOverlay.tsx` passes `artworkUrl={artworkSrc ?? undefined}`, allowing a fallback `GET /api/music-files/{id}/artwork` call when `artworkSrc` is `null`.

---

## 2. Phased Architecture & Design

### Phase 1 — Low-Risk Query, Projection & Frontend Redundancy Fixes (No Schema Change)

#### 2.1 Single-Query Metadata Suggestions (`MusicFileRepository`, `MusicFileService`)
- Replace the 2–3 `SELECT DISTINCT` queries in `getMetadataSuggestions(userId, artist)` with one query returning distinct `(TRIM(m.artist), TRIM(m.album))` pairs for `ACTIVE` tracks belonging to `userId`:
  - `SELECT DISTINCT TRIM(COALESCE(m.artist, '')), TRIM(COALESCE(m.album, '')) FROM MusicFile m WHERE m.user.id = :userId AND m.status = :status AND (TRIM(COALESCE(m.artist, '')) != '' OR TRIM(COALESCE(m.album, '')) != '')`
- In `MusicFileService.getMetadataSuggestions`, iterate the pairs once to build:
  - `artists`: sorted distinct non-empty artist names (`ASC`).
  - `albums`: when `artist` is provided, place albums matching `artist` (case-insensitive, trimmed) first in alphabetical order, followed by remaining distinct albums in alphabetical order; otherwise all distinct albums sorted alphabetically.

#### 2.2 Lyrics-Free Projections for List & Queue Endpoints
- Introduce a projection interface `MusicFileListRow` (covering `id`, `fileName`, `title`, `artist`, `album`, `year`, `genre`, `trackNumber`, `durationMs`, `fileSize`, `artworkStorageKey`, `playCount`, `lastPlayedAt`, `tagSyncStatus`, `createdAt` — excluding `lyrics`, `storageKey`, `artworkMimeType`, `user`).
- Add `MusicFileDto.from(row: MusicFileListRow, artworkUrl: String?)` and `MusicFileService.toDto(row: MusicFileListRow)`.
- Convert read-only list/lookup queries to return `MusicFileListRow` (or `PlaylistItemRow` for `PlaylistService.getPlaylistDetail`):
  - `GET /api/music-files` & `GET /api/music-files/all` (`MusicFileRepository`)
  - `GET /api/music-files/recently-played` (`RecentlyPlayedService` cold-start & warm-cache paths)
  - `GET /api/users/me/playback` (`PlaybackService.getPlaybackState`)
  - `GET /api/playlists/{id}` (`PlaylistService.getPlaylistDetail` via a dedicated read-only projection query; keep `JOIN FETCH pi.musicFile` for write operations `addTracks`, `removeTrack`, `reorderTracks`, `reorder` where entity state/mutation is needed)
- Keep full `MusicFile` entity loading for `GET /api/music-files/{id}`, downloads, playback streaming URL, tag sync, audio editing, and lyrics auto-fetch.

#### 2.3 Reuse Signed Artwork URLs in `PlaylistService.toDetailDto`
- Compute `coverArtworkUrls` from the already-built `itemDtos` (`track.id` and `track.artworkUrl`) in `toDetailDto`, avoiding duplicate `storageService.generatePresignedGetUrl` calls for the first 4 unique cover tracks.
- Also in `PlaylistService.toSummaryDto` (`createPlaylist`, `updatePlaylist`), avoid duplicate signing when `items` is empty or small.

#### 2.4 Authoritative `artworkUrl` Prop in `PlayerLyricsOverlay.tsx`
- Change `artworkUrl={artworkSrc ?? undefined}` to `artworkUrl={artworkSrc}` so `TrackArtwork` receives `null` (not `undefined`) when no artwork URL is present on the track DTO, preventing unnecessary `GET /api/music-files/{id}/artwork` fallback calls.

---

### Phase 2 — Infinite Scroll Count Avoidance & Indexed Sort/Search (Schema Migration `V12`)

#### 2.5 Skip `COUNT(*)` on Subsequent Infinite-Scroll Pages (`page >= 1`)
- Add an optional query parameter `includeTotal: Boolean = true` to `GET /api/music-files`:
  - When `includeTotal = true` (default, and used on `page == 0`): execute `Page` query as today so `totalElements` and `totalPages` remain accurate.
  - When `includeTotal = false` (passed by `useInfiniteMusicFiles` for `pageParam > 0`): execute a `Slice` query (`size + 1` rows without `countQuery`), and map to a `PageImpl`-compatible response or `hasNext` metadata (`last = !slice.hasNext()`, `totalElements = -1` / `totalPages = -1` or omitted if frontend relies on `pages[0].totalElements` and `lastPage.last`).
- Update `useInfiniteMusicFiles.ts`:
  - Pass `includeTotal: pageParam === 0`.
  - Update `getNextPageParam`: check `lastPage.last ? undefined : lastPage.number + 1` (not relying on `lastPage.totalPages` when `includeTotal === false`).
  - Keep `totalTrackCount = infiniteData?.pages[0]?.totalElements ?? tracks.length`.

#### 2.6 Materialized Korean-Priority Sort Keys & Search Indexing (`V12`)
- PostgreSQL `LOWER()` and regex (`~*`) operators depend on collation and cannot always be used inside `GENERATED ALWAYS AS (...) STORED` columns. Instead, maintain `sort_bucket` and `sort_key` deterministically in the application (`MusicFile` entity) and backfill existing rows in Flyway `V12`:
  - `sort_bucket SMALLINT NOT NULL DEFAULT 4`:
    - `1`: starts with Hangul (`[가-힣ㄱ-ㅎ]`)
    - `2`: starts with ASCII letter (`[A-Za-z]`)
    - `3`: starts with ASCII digit (`[0-9]`)
    - `4`: all others
  - `sort_key VARCHAR(500) NOT NULL DEFAULT ''`: `LOWER(TRIM(COALESCE(title, file_name)))` (truncated safely to 500 chars).
- Sync `sortBucket` and `sortKey` on `MusicFile` creation (`completeDirectUpload`, `uploadViaProxy`, `AudioEditorService` copy save) and updates (`updateMetadata`, `AudioEditorService` overwrite, `@PrePersist` / `@PreUpdate` hook).
- Flyway `V12__add_music_file_sort_and_search_indexes.sql`:
  1. Add `sort_bucket` and `sort_key` columns and backfill from `TRIM(COALESCE(title, file_name))`.
  2. Create partial composite index:
     ```sql
     CREATE INDEX IF NOT EXISTS idx_music_file_user_korean_sort
         ON music_file(user_id, sort_bucket ASC, sort_key ASC, id ASC)
         WHERE status = 'ACTIVE';
     ```
  3. Evaluate `pg_trgm` availability on target PostgreSQL: if permitted, add a GIN `gin_trgm_ops` index on `LOWER(COALESCE(title, '') || ' ' || COALESCE(artist, '') || ' ' || COALESCE(album, '') || ' ' || file_name)` and align search predicate to match the indexed expression; if `CREATE EXTENSION pg_trgm` is restricted in managed hosting, keep the `STRPOS` predicate and rely on `idx_music_file_user_korean_sort` for index-ordered scanning.
- Update `MusicFileRepository` Korean-priority `ORDER BY` clauses to `ORDER BY sort_bucket ASC, sort_key ASC, id ASC` (and `Slice` variants for `includeTotal = false`).

---

## 3. Compatibility & Risk Analysis

- **API Backward Compatibility:**
  - `MusicFileDto` JSON shape does not change (`lyrics` was already `null` in list responses).
  - `GET /api/music-files` defaults `includeTotal = true`, preserving existing behavior for external callers/tests; only `useInfiniteMusicFiles` opts into `includeTotal = false` on `page >= 1`.
- **Sort Equivalence:**
  - Application-computed `sortBucket` / `sortKey` must use `Locale.ROOT` lowercase and identical leading-character classification (`가-힣ㄱ-ㅎ`, `a-zA-Z`, `0-9`, else `4`) so ordering matches the prior PostgreSQL regex `CASE`.
- **Database Migration Safety:**
  - On large tables, backfill `UPDATE` in `V12` should run cleanly; since current user libraries are bounded by the 2 GB per-user quota, row counts are small enough for a single transactional Flyway migration.
