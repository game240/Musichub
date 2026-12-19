# GET Query & List Loading Optimization Implementation Plan

Design spec: [2026-12-19-get-query-optimization-design.md](../specs/2026-12-19-get-query-optimization-design.md)

## Phase 1 — Low-Risk Query, Projection & Frontend Fixes

- [x] Cut feature branch `feat/get-query-optimization` from `dev`
- [x] Unify `GET /api/music-files/metadata-suggestions` into a single DB query:
  - [x] Replace `findDistinctArtistsByUserIdAndStatus`, `findDistinctAlbumsByUserIdAndStatus`, and `findDistinctAlbumsByUserIdAndArtistAndStatus` calls in `MusicFileService.getMetadataSuggestions` with a single `findDistinctArtistAndAlbumSuggestions` query in `MusicFileRepository.kt`
  - [x] Compute sorted `artists` and artist-prioritized `albums` in one pass in `MusicFileService.kt`
  - [x] Add/update unit tests in `backend/src/test/kotlin/com/musichub/backend/domain/music/MusicFileServiceUpdateTest.kt` verifying single-query execution and ordering
- [x] Exclude `lyrics` (`TEXT`) from read-only list/queue/playlist queries:
  - [x] Add `MusicFileFields` interface and `MusicFileSummary` read-only `@Immutable` entity + `MusicFileSummaryRepository` (all `MusicFileDto` fields except `lyrics`) and `MusicFileDto.from(fields: MusicFileFields, artworkUrl: String?)`
  - [x] Add `MusicFileService.toDto(fields: MusicFileFields)`
  - [x] Update `MusicFileSummaryRepository.kt` and `MusicFileService.kt` (`listMusicFiles`, `listAllMusicFiles`) to select explicit columns (no `SELECT *`, no `lyrics`)
  - [x] Update `RecentlyPlayedService.kt` to use `MusicFileSummaryRepository`
  - [x] Update `PlaybackService.kt` (`getPlaybackState`) to use `MusicFileSummaryRepository`
  - [x] Add read-only `PlaylistItemSummaryRow` projection query in `PlaylistItemRepository.kt` and use it in `PlaylistService.getPlaylistDetail` (keep `JOIN FETCH pi.musicFile` for write methods)
  - [x] Reuse `itemDtos` `track.artworkUrl` inside `PlaylistService.toDetailDtoFromItemDtos` instead of re-signing cover artwork URLs
  - [x] Update affected backend unit tests (`RecentlyPlayedServiceTest.kt`, `PlaybackServiceTest.kt`, `PlaylistServiceTest.kt`, `MusicFileDirectUploadTest.kt`, `MusicFileDownloadTest.kt`, `MusicFileBatchDownloadTest.kt`, `MusicFileServiceUpdateTest.kt`)
- [x] Fix frontend `PlayerLyricsOverlay.tsx` fallback artwork call:
  - [x] Pass `artworkUrl={artworkSrc}` instead of `artworkUrl={artworkSrc ?? undefined}` to `TrackArtwork`
- [x] Verify Phase 1:
  - [x] Backend: `cd backend && JAVA_HOME=/home/ubuntu/apps/jdk21 bash gradlew test`
  - [x] Frontend: `cd frontend && npm run lint && npx prettier --check src/components/pages/player/lyrics/PlayerLyricsOverlay.tsx && npm run build`

## Phase 2 — Infinite Scroll `COUNT(*)` Avoidance & Indexed Sort/Search

- [x] Skip `COUNT(*)` on infinite-scroll pages `>= 1`:
  - [x] Add `Slice<MusicFileSummary>` variants in `MusicFileSummaryRepository.kt` for Korean-priority list/search and `Pageable`-based queries (`queryByUserIdAndStatus`)
  - [x] Add `@RequestParam(defaultValue = "true") includeTotal: Boolean` to `MusicFileController.listMusicFiles` and handle `includeTotal = false` via `MusicFileService.listMusicFilesSlice`
  - [x] Update `frontend/src/types/music.ts` (`Slice<T>`), `frontend/src/api/musicApi.ts` (`listMusicFiles` `includeTotal` param), and `frontend/src/utils/useInfiniteMusicFiles.ts` (`pageParam === 0`, `getNextPageParam` checking `lastPage.last`)
  - [x] Add unit tests in `MusicFileServiceUpdateTest.kt` covering `listMusicFilesSlice` (Korean priority, search, custom sort)
- [x] Add materialized sort keys and index (`V12`):
  - [x] Add `sortBucket` and `sortKey` fields + `refreshSortKeys()` (`init` / `@PrePersist` / `@PreUpdate`) to `MusicFile.kt` (matching `^[가-힣ㄱ-ㅎ]`, `^[A-Za-z]`, `^[0-9]`, else `4`, and `LOWER(TRIM(COALESCE(title, file_name)))`)
  - [x] Verify all `MusicFile` creation/update paths (`MusicFile.init`, `updateMetadata`, `@PrePersist`/`@PreUpdate`) refresh `sortBucket` / `sortKey`
  - [x] Create `backend/src/main/resources/db/migration/V12__add_music_file_sort_and_search_indexes.sql` with `sort_bucket`, `sort_key` backfill and partial index `idx_music_file_user_korean_sort` (leaving `pg_trgm` as optional DBA step to avoid extension privilege failures)
  - [x] Update `MusicFileSummaryRepository.kt` native Korean-priority queries to `ORDER BY sort_bucket ASC, sort_key ASC, id ASC`
- [ ] Verify Phase 2 end-to-end:
  - [ ] Run `EXPLAIN ANALYZE` on representative PostgreSQL data after Flyway `V12` migration to confirm `idx_music_file_user_korean_sort` index usage and absence of `Sort` / `COUNT(*)` on `page >= 1`
  - [x] Backend: `cd backend && JAVA_HOME=/home/ubuntu/apps/jdk21 bash gradlew test --rerun-tasks`
  - [x] Frontend: `cd frontend && npm run lint && npx prettier --check src/types/music.ts src/api/musicApi.ts src/utils/useInfiniteMusicFiles.ts && npm run build`
- [ ] Propose commit message and obtain approval before committing/merging into `dev`
