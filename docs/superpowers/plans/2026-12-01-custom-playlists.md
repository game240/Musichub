# Custom Playlists Implementation Plan

- **Date:** 2026-12-01
- **Spec:** [docs/superpowers/specs/2026-12-01-custom-playlists-design.md](file:///c:/vscode/Musichub/docs/superpowers/specs/2026-12-01-custom-playlists-design.md)
- **Status:** Implemented (Pending StyleSeed / Live E2E Verification)
- **Branch:** `feat/custom-playlists` (cut from `dev`)

---

## 1. Execution Rules

- `AGENTS.md`: Design approved before implementation; plan written before touching code.
- Frontend component hierarchy: keep `atoms/`, `molecules/`, `organisms/`, `templates/` domain-agnostic; place playlist components under `frontend/src/components/pages/playlists/` and Home card under `frontend/src/components/pages/home/cards/`.
- Verify backend (`./gradlew test`) and frontend (`npm --prefix frontend run build`, `lint`, `format:check`, plus StyleSeed checks) before reporting completion.

---

## 2. Step-by-Step Milestones

### Milestone 1: Database Migration & Backend Domain Model
- [x] Create `backend/src/main/resources/db/migration/V7__create_playlists.sql` defining `playlist` and `playlist_item` tables (allowing duplicate `music_file_id` rows per playlist), indexes, and `ON DELETE CASCADE` foreign keys.
- [x] Create `backend/src/main/kotlin/com/musichub/backend/domain/playlist/Playlist.kt` and `PlaylistItem.kt` matching Flyway schema (`ddl-auto: validate`).
- [x] Create `PlaylistRepository.kt` and `PlaylistItemRepository.kt` with `JOIN FETCH` queries to prevent N+1 queries.

### Milestone 2: Backend Service, Controller & Tests
- [x] Create `backend/src/main/kotlin/com/musichub/backend/domain/playlist/PlaylistService.kt`:
  - `listPlaylists(userId)` with batch item fetch, active track filtering, total duration, and up to 4 distinct presigned artwork URLs.
  - `createPlaylist(userId, request)` with optional initial `musicFileIds`.
  - `getPlaylistDetail(userId, playlistId)` returning ordered `PlaylistTrackDto` list.
  - `updatePlaylist(userId, playlistId, request)` and `deletePlaylist(userId, playlistId)`.
  - `addTracks(userId, playlistId, request)` appending all valid requested tracks (duplicates allowed) and returning `addedCount` / `totalTrackCount`.
  - `removeTrack(userId, playlistId, itemId)` removing by `itemId` with position compaction.
  - `reorderTracks(userId, playlistId, orderedItemIds)` with exact-set validation.
- [x] Create `backend/src/main/kotlin/com/musichub/backend/domain/playlist/PlaylistController.kt` exposing `/api/playlists` endpoints and DTOs.
- [x] Create `PlaylistServiceTest.kt` and `PlaylistControllerTest.kt` under `backend/src/test/kotlin/com/musichub/backend/domain/playlist/` and run `./gradlew test`.
- [x] Update `backend/src/main/kotlin/com/musichub/backend/domain/playback/PlaybackService.kt` to remove `.distinct()` on `queueTrackIds` and `shuffledTrackIds` in `getPlaybackState` and `updatePlaybackState`, and update `PlaybackServiceTest.kt` to verify duplicate track IDs persist in order.

### Milestone 3: Frontend API, Types & Shared Playlist Components
- [x] Create `frontend/src/types/playlist.ts` and `frontend/src/api/playlistApi.ts`.
- [x] Create `frontend/src/components/pages/playlists/PlaylistCoverArt.tsx` (2×2 collage, single artwork, or fallback gradient/icon).
- [x] Create `frontend/src/components/pages/playlists/PlaylistFormModal.tsx` (create & edit modal using `Modal`).
- [x] Create `frontend/src/components/pages/playlists/AddToPlaylistModal.tsx` (select existing playlist or create new and add tracks).

### Milestone 4: Playlist Detail Screen, Global Queue Duplicate Support & Home/Library Integration
- [x] Update `frontend/src/stores/playerStore.ts` to allow duplicates across `playTrack`, `initPlaybackState`, `addToQueue`, `addTracksToQueue`, and make `removeFromQueue`, `reorderQueue`, `toggleShuffle` index-safe for duplicate `track.id` entries.
- [x] Update `GlobalPlayer.tsx` and `PlayerQueueDrawer.tsx` to pass and highlight active queue item by `queueIndex`.
- [x] Update `HomePage.tsx` and `LibraryPage.tsx` queue-add toast handlers to match always-allow-duplicates behavior.
- [x] Extract shared `useVerticalDragAndDrop.ts` / `useFlipList.ts` in `frontend/src/utils/` and create `AddTracksFromLibraryModal.tsx`, `PlaylistTrackRow.tsx`, and `PlaylistDetailPage.tsx` (Play All, Shuffle Play, optimistic drag reorder keyed by `itemId` with `useFlipList`, remove track by `itemId`, edit, delete, index-accurate playback handoff to `usePlayerStore`).
- [x] Replace `HomePlaylistsPlaceholder.tsx` usage in `frontend/src/components/pages/home/HomePage.tsx` with `HomePlaylistsSection.tsx` (real API data, `+` create modal, hover instant play, click to navigate `/playlists/:id`).
- [x] Update `frontend/src/App.tsx` to route `/playlists/:id` to `PlaylistDetailPage`.
- [x] Update `frontend/src/components/pages/library/track/TrackRow.tsx`, `BatchActionBar.tsx`, and `LibraryPage.tsx` to support adding single or batch-selected tracks via `AddToPlaylistModal`.

### Milestone 5: Verification & Visual Review
- [x] Run backend tests: `./gradlew test` (inside `backend/`).
- [x] Run frontend checks:
  - `npm --prefix frontend run build`
  - `npm --prefix frontend run lint`
  - `npm --prefix frontend run format:check`
- [ ] Perform StyleSeed visual review (`ss-review` / `ss-score` / `ss-verify`) on Home playlist section, modals, and `PlaylistDetailPage`.
