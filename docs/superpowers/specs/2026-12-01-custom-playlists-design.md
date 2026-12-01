# Design: Custom Playlists

- **Date:** 2026-12-01
- **Status:** Approved
- **Target Components:**
  - Database: `backend/src/main/resources/db/migration/V7__create_playlists.sql`
  - Backend:
    - `backend/src/main/kotlin/com/musichub/backend/domain/playlist/*`
    - `backend/src/main/kotlin/com/musichub/backend/domain/playback/PlaybackService.kt`
  - Frontend:
    - `frontend/src/App.tsx`
    - `frontend/src/types/playlist.ts`
    - `frontend/src/api/playlistApi.ts`
    - `frontend/src/stores/playerStore.ts`
    - `frontend/src/components/pages/player/GlobalPlayer.tsx`
    - `frontend/src/components/pages/player/queue/PlayerQueueDrawer.tsx`
    - `frontend/src/components/pages/home/HomePage.tsx`
    - `frontend/src/components/pages/home/cards/HomePlaylistsSection.tsx` (replaces `HomePlaylistsPlaceholder.tsx`)
    - `frontend/src/components/pages/playlists/*`
    - `frontend/src/components/pages/library/LibraryPage.tsx`
    - `frontend/src/components/pages/library/track/TrackRow.tsx`
    - `frontend/src/components/pages/library/track/BatchActionBar.tsx`

---

## 1. Overview & Architecture Decisions

### 1.1 Entry & Navigation Structure
- **Home Dashboard (`HomePlaylistsSection`) serves as the playlist list:**
  - The existing `HomePlaylistsPlaceholder` Bento card on `/` already provides the horizontal playlist carousel, `+` creation trigger, and card hover play affordance.
  - Instead of adding a redundant `/playlists` list page or extra sidebar menu item, `/` remains the primary entry point for browsing and creating playlists.
- **Dedicated Playlist Detail View (`/playlists/:id`):**
  - Clicking a playlist card on Home navigates to `/playlists/:id` (`PlaylistDetailPage`), mirroring how `VinylCollectionCard` navigates to `/library`.
  - `PlaylistDetailPage` provides full track playback (Play All / Shuffle Play), track removal, drag-and-drop track reordering, and playlist edit/delete actions.

### 1.2 Cover Artwork Policy
- **Auto-generated Cover Collage (Phase 1):**
  - No manual cover image upload in Phase 1.
  - Each playlist automatically derives up to 4 artwork URLs (`coverArtworkUrls`) from its ordered `ACTIVE` tracks that have artwork.
  - UI renders:
    - 4 artworks: 2×2 square collage
    - 2–3 artworks: split collage or primary cover
    - 1 artwork: full-bleed cover image
    - 0 artworks: Linear dark gradient + `ListMusic` icon fallback

### 1.3 Duplicate Track Policy (Playlists & Global Playback Queue)
- **Always allow duplicate tracks in both custom playlists and the global playback queue:**
  - **Custom Playlists:** Users may add the same track multiple times at different positions in a playlist. Each entry in `playlist_item` is uniquely identified by its own surrogate primary key `id` (`itemId`), so removing or reordering a specific occurrence operates strictly on `itemId` rather than `musicFileId`.
  - **Auto-generated Cover Collage:** `coverArtworkUrls` selects up to 4 **distinct** track artworks (preserving first appearance order) so repeating a track does not duplicate the same image across the 2×2 collage.
  - **Global Playback Queue (`PlaybackService` & `playerStore`):**
    - Remove all deduplication in `PlaybackService.kt` (`getPlaybackState`, `updatePlaybackState` `.distinct()` calls) and `playerStore.ts` (`playTrack`, `initPlaybackState`, `addToQueue`, `addTracksToQueue`).
    - Playing a playlist with duplicates queues and plays every entry in exact order (e.g., `A → B → A`).
    - Queue mutations (`removeFromQueue`, `reorderQueue`, `toggleShuffle`, `playTrack` shuffle) operate by **occurrence index** rather than `track.id` filtering/lookup, and `PlayerQueueDrawer` highlights the active row using `queueIndex` so duplicate rows are handled cleanly.
    - `addToQueue` and `addTracksToQueue` always append tracks (including duplicates) and show standard added toast feedback.

---

## 2. Database Schema (`V7__create_playlists.sql`)

```sql
CREATE TABLE playlist (
    id          BIGSERIAL PRIMARY KEY,
    user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name        VARCHAR(120) NOT NULL,
    description VARCHAR(500),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_playlist_user_updated
    ON playlist(user_id, updated_at DESC, id DESC);

CREATE TABLE playlist_item (
    id            BIGSERIAL PRIMARY KEY,
    playlist_id   BIGINT NOT NULL REFERENCES playlist(id) ON DELETE CASCADE,
    music_file_id BIGINT NOT NULL REFERENCES music_file(id) ON DELETE CASCADE,
    position      INT NOT NULL,
    added_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_playlist_item_order
    ON playlist_item(playlist_id, position ASC, id ASC);

CREATE INDEX idx_playlist_item_track
    ON playlist_item(playlist_id, music_file_id);
```

- Because `MusicFileService.deleteMusicFile` hard-deletes `music_file` rows, `ON DELETE CASCADE` on `playlist_item.music_file_id` automatically cleans up playlist references without orphan records.
- Ordering always uses `position ASC, id ASC`; track removal and drag-and-drop reorder normalize positions to `0..n-1`.

---

## 3. Backend Design (`domain/playlist/`)

### 3.1 Entities & Repositories
- `Playlist`: `@Entity @Table(name = "playlist")` with `id`, `user`, `name`, `description`, `createdAt`, `updatedAt`.
- `PlaylistItem`: `@Entity @Table(name = "playlist_item")` with `id`, `playlist`, `musicFile`, `position`, `addedAt`.
- `PlaylistRepository`:
  - `findAllByUserIdOrderByUpdatedAtDescIdDesc(userId: Long): List<Playlist>`
  - `findByIdAndUserId(id: Long, userId: Long): Optional<Playlist>`
- `PlaylistItemRepository`:
  - `findAllWithMusicFileByPlaylistIdOrderByPosition(playlistId: Long): List<PlaylistItem>` (`JOIN FETCH pi.musicFile` to avoid N+1)
  - `findAllWithMusicFileByPlaylistIds(playlistIds: Collection<Long>): List<PlaylistItem>` (`JOIN FETCH pi.musicFile` for batch summary mapping without N+1)
  - `findByIdAndPlaylistId(id: Long, playlistId: Long): Optional<PlaylistItem>`

### 3.2 DTOs & Endpoints (`/api/playlists`)

| Method | Path | Purpose | Response |
|---|---|---|---|
| `GET` | `/api/playlists` | List user's playlists with counts, duration, and up to 4 artwork URLs | `List<PlaylistSummaryDto>` |
| `POST` | `/api/playlists` | Create playlist (optional initial `musicFileIds`) | `201 Created` `PlaylistSummaryDto` |
| `GET` | `/api/playlists/{id}` | Get playlist metadata and ordered tracks | `PlaylistDetailDto` |
| `PATCH` | `/api/playlists/{id}` | Update `name` and/or `description` | `PlaylistSummaryDto` |
| `DELETE` | `/api/playlists/{id}` | Delete playlist | `204 No Content` |
| `POST` | `/api/playlists/{id}/tracks` | Add one or more tracks (`musicFileIds`, duplicates allowed) | `AddPlaylistTracksResponse` (`addedCount`, `totalTrackCount`) |
| `DELETE` | `/api/playlists/{id}/tracks/{itemId}` | Remove a track item and compact positions | `204 No Content` |
| `PUT` | `/api/playlists/{id}/tracks/order` | Reorder tracks (`orderedItemIds: List<Long>`) | `PlaylistDetailDto` |

### 3.3 Validation & Security Rules
- All endpoints require JWT authentication (`anyRequest().authenticated()`).
- Every playlist lookup validates `userId == principal.id`; missing or non-owned IDs throw `NoSuchElementException` (`404 Not Found`).
- `name` is trimmed, required, and bounded to 1–120 characters (`@NotBlank`, `@Size(max = 120)`). `description` is trimmed and bounded to 500 characters.
- When adding tracks, `musicFileRepository.findAllByIdInAndUserIdAndStatus(ids, userId, MusicFileStatus.ACTIVE)` ensures only the user's own `ACTIVE` tracks can be added; if none of the requested IDs are valid, throw `NoSuchElementException` or `IllegalArgumentException`.
- `reorderTracks` requires `orderedItemIds` to contain no duplicates and match the exact set of item IDs currently in the playlist; otherwise throws `IllegalArgumentException` (`400 Bad Request`).
- All `MusicFileDto` and `coverArtworkUrls` values include presigned R2 URLs computed in memory via `StorageService.generatePresignedGetUrl`.

### 3.4 Global Playback Queue Duplicate Support (`PlaybackService.kt`)
- `user_playback_state.queue_track_ids` and `shuffled_track_ids` (`BIGINT[]`) already support duplicate elements.
- Remove `.distinct()` from `getPlaybackState` and `updatePlaybackState` in `PlaybackService.kt` so persisted queues retain exact duplicate track sequences across reloads and devices.
- Update `PlaybackServiceTest.kt` to verify duplicate track IDs are preserved in `queue` and `shuffledQueue`.

---

## 4. Frontend Design (`AGENTS.md` Compliant)

### 4.1 Component Structure
Following `AGENTS.md` (`pages/<domain>/* -> organisms -> molecules -> atoms`):

```text
frontend/src/
├── api/
│   └── playlistApi.ts
├── types/
│   └── playlist.ts
└── components/
    └── pages/
        ├── home/
        │   ├── HomePage.tsx
        │   └── cards/
        │       └── HomePlaylistsSection.tsx    (replaces HomePlaylistsPlaceholder.tsx)
        ├── library/
        │   ├── LibraryPage.tsx                 (opens AddToPlaylistModal for single/batch tracks)
        │   └── track/
        │       ├── TrackRow.tsx                (adds "플레이리스트에 추가" menu action)
        │       └── BatchActionBar.tsx          (adds "플레이리스트에 추가" batch action)
        └── playlists/
            ├── PlaylistCoverArt.tsx            (auto-generated 2x2 / single / fallback cover)
            ├── PlaylistFormModal.tsx           (create / edit name & description)
            ├── AddToPlaylistModal.tsx          (pick existing or inline-create playlist)
            └── detail/
                ├── PlaylistDetailPage.tsx      (header, controls, track list)
                ├── PlaylistTrackRow.tsx        (draggable row with play, queue, remove)
                └── usePlaylistDragAndDrop.ts   (zero-dep HTML5 + touch DnD hook)
```

### 4.2 Routing (`App.tsx`)
- Extend `AppRoute`:
  - Add `'playlist-detail'` matched when `pathname` is `/playlists/:id` (`/^\/playlists\/(\d+)$/`).
  - Track `selectedPlaylistId: number | null` synced with `window.location.pathname` and `popstate`.
  - Provide `navigateToPlaylist(id: number)` callback to `HomePage`.
- If an invalid/non-existent playlist is opened (404), show a clean empty/error state with a button to return home (`/`).

### 4.3 Home Integration (`HomePlaylistsSection.tsx`)
- Queries `useQuery({ queryKey: ['playlists'], queryFn: playlistApi.listPlaylists })`.
- Shows skeleton cards while loading, empty state CTA (`첫 플레이리스트 만들기`) when empty, and horizontal carousel cards when populated.
- `+` button opens `PlaylistFormModal` in create mode.
- Clicking a card navigates to `/playlists/:id`.
- Clicking the hover `Play` button fetches `playlistApi.getPlaylist(id)` (or uses cached query data) and calls `usePlayerStore.getState().playTrack(tracks[0], { playlist: tracks, targetIndex: 0 })` without leaving Home (shows info toast if the playlist is empty).

### 4.4 Library Integration (`LibraryPage.tsx`, `TrackRow.tsx`, `BatchActionBar.tsx`)
- `TrackRow`: adds `"플레이리스트에 추가"` action button/menu item.
- `BatchActionBar`: adds `"플레이리스트에 추가"` button next to `"대기열 추가"`.
- Both pass `[track]` or `selectedTracks` into `AddToPlaylistModal`, which lists the user's playlists (with track counts & mini cover art) and includes a quick inline `"새 플레이리스트 만들어 추가"` option.

### 4.5 Playlist Detail (`PlaylistDetailPage.tsx`)
- **Header:**
  - `PlaylistCoverArt` (large), playlist title, optional description, track count + formatted total duration, back-to-home button.
  - Primary actions: `전체 재생`, `셔플 재생`, `이름/설명 수정` (`PlaylistFormModal`), `삭제` (`ConfirmDialog`).
- **Track List & Reordering:**
  - Displays ordered tracks with index/equalizer, artwork, title/artist, album, duration, `대기열에 추가`, `플레이리스트에서 제거`, and `GripVertical` drag handle.
  - Because the same track can appear multiple times, React keys and `useFlipList` keys use `item.itemId` (unique per `playlist_item` row), not `track.id`.
  - Reordering applies optimistic UI update + `useFlipList` smooth animation, calls `PUT /api/playlists/{id}/tracks/order`, and rolls back with an error toast on failure.
  - Invalidates `['playlists']` and `['playlist', id]` React Query caches on any mutation.

### 4.6 Global Playback Queue Updates (`playerStore.ts`, `GlobalPlayer.tsx`, `PlayerQueueDrawer.tsx`)
- **`playerStore.ts`:**
  - `playTrack`: keep `playlist` items as-is without `seenIds` deduplication; when `isShuffle` is active, exclude only the single played occurrence (by index) before shuffling the rest.
  - `initPlaybackState`: keep `state.queue` and `state.shuffledQueue` without `Set` filtering.
  - `addToQueue` / `addTracksToQueue`: always append incoming tracks to `queue` (and `shuffledQueue` when shuffle is active) without duplicate rejection.
  - `removeFromQueue(index)`: remove only the item at `index` from the active list (and corresponding occurrence from the paired list, or rebuild cleanly without deleting other occurrences of the same `track.id`), adjusting `queueIndex` based on `index` comparison.
  - `reorderQueue(fromIndex, toIndex)`: track `queueIndex` directly during the `fromIndex → toIndex` move (`queueIndex === fromIndex` → `toIndex`; shifted range adjusted by `±1`) instead of `activeList.findIndex(t => t.id === currentTrack.id)`.
  - `toggleShuffle`: when enabling shuffle, exclude only the item at `queueIndex` (`queue.filter((_, i) => i !== queueIndex)`) and place `currentTrack` at index 0; when disabling shuffle, resolve `originalIdx` cleanly.
- **`GlobalPlayer.tsx` & `PlayerQueueDrawer.tsx`:**
  - Pass `queueIndex` to `PlayerQueueDrawer` and highlight only `idx === queueIndex` (instead of `track.id === currentTrackId`) so duplicate tracks in the queue don't highlight multiple rows simultaneously.
- **`HomePage.tsx` & `LibraryPage.tsx`:**
  - Update `handleAddToQueue` / `handleBatchAddToQueue` to always show success toast (`"재생목록에 추가했습니다."` / `"N곡을 재생목록에 추가했습니다."`).

---

## 5. Verification Plan

1. **Backend Tests:**
   - Unit/slice tests for `PlaylistService` & `PlaylistController` covering CRUD, ownership isolation (404 on other user's playlist), `ACTIVE` track validation, duplicate track addition and independent `itemId` removal, position compaction on remove, and reorder permutation validation.
   - Run `./gradlew test`.
2. **Frontend Quality Checks:**
   - Run `npm --prefix frontend run build` (TypeScript + Vite build).
   - Run `npm --prefix frontend run lint` and `npm --prefix frontend run format:check`.
3. **Visual & UX Verification:**
   - Run StyleSeed (`ss-review` / `ss-score` / `ss-verify`) per `AGENTS.md` before final presentation.
