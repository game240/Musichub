# Design: Player Lyrics & Now Playing Overlay UI

- **Date:** 2026-12-15
- **Branch:** `feat/player-lyrics-ui`
- **Target Components:**
  - Frontend:
    - `frontend/src/components/pages/player/GlobalPlayer.tsx`
    - `frontend/src/components/pages/player/lyrics/lrcParser.ts`
    - `frontend/src/components/pages/player/lyrics/LyricsViewer.tsx`
    - `frontend/src/components/pages/player/lyrics/PlayerLyricsOverlay.tsx`
    - `frontend/src/components/organisms/EditMetadataModal.tsx`
    - `frontend/src/components/molecules/TrackArtwork.tsx`

---

## 1. Background & Problem Statement

Musichub already extracts, persists, edits, and syncs `MusicFile.lyrics` across database and R2 audio tags (`JaudiotaggerMetadataReader`, `MusicFileService`, `EditMetadataModal`). However, there is currently no listening-facing UI to view lyrics while playing a track:
- List/playback endpoints intentionally omit `lyrics` (`includeLyrics = false`) for initial load performance.
- Only `EditMetadataModal` fetches and displays `lyrics` for editing.
- Clicking the left track-info section of `GlobalPlayer` currently does nothing on desktop and opens the queue drawer on mobile (duplicating the right queue button).

---

## 2. Goals & Non-Goals

### Goals
- **G-1 (Now Playing / Lyrics Trigger)**: Make the left track-info region of `GlobalPlayer` (artwork, title, artist) an interactive trigger that toggles a Now Playing & Lyrics overlay above the bottom player dock on both desktop and mobile.
- **G-2 (Preserve Initial Load Optimization)**: Lazy-load full track detail (`musicApi.getMusicFile(currentTrack.id)`) via React Query only when the lyrics overlay is open.
- **G-3 (Plain & LRC Synced Lyrics)**: Automatically detect LRC timestamp tags (`[mm:ss.xx]`, `[mm:ss.xxx]`, `[mm:ss]`) and `[offset:]` metadata; render synced lyrics with active-line highlighting, smart auto-scroll (pausing on user scroll with a quick return button), and click-to-seek (`seekTo`), while falling back cleanly to plain lyrics rendering when no timestamps exist.
- **G-4 (Seamless Inline Editing & Cache Sync)**: Support adding/editing lyrics directly from the overlay via `EditMetadataModal`, updating React Query (`['music-file', id]`, library/playlist queries) and `usePlayerStore.updateTrackInfo` immediately upon save.
- **G-5 (Mutual Exclusion & Back Navigation)**: Unify drawer state in `GlobalPlayer` (`activeDrawer: 'none' | 'queue' | 'lyrics'`) with browser history (`musichubDrawer`) and `Escape` key support so queue and lyrics overlays never conflict.

### Non-Goals
- External third-party lyrics API lookup/scraping.
- Backend schema or API contract changes (`GET /api/music-files/{id}` already returns `lyrics`).

---

## 3. Architecture & UI Design

### 3.1 Trigger & Drawer State in `GlobalPlayer.tsx`
- Replace `isQueueOpen: boolean` with `activeDrawer: 'none' | 'queue' | 'lyrics'`.
- History state `window.history.state.musichubDrawer` stores `'queue' | 'lyrics'`:
  - Opening a drawer when `'none'` pushes one history entry; switching directly between `'queue'` and `'lyrics'` replaces `window.history.state` (`replaceState`) so the back button returns cleanly to `'none'`.
  - Closing pops history only when the current entry holds `musichubDrawer`.
- **Desktop Left Section**: Convert the metadata container into a `<button>` (or accessible interactive region) with subtle hover state, `ChevronUp`/`ChevronDown` or lyrics indicator, active highlight when `activeDrawer === 'lyrics'`, and tooltip `"가사 및 곡 정보 보기"`.
- **Mobile Left Section**: Tapping the left track metadata area toggles `'lyrics'`, while the right `ListMusic` button toggles `'queue'`.

### 3.2 `PlayerLyricsOverlay.tsx`
- Positioned `fixed inset-0 top-0 bottom-16 md:bottom-20 z-40` so the bottom `GlobalPlayer` dock (seek bar, transport controls, volume) stays visible and interactive.
- Atmospheric dark backdrop (`#08090a`) with subtle blurred artwork wash (when `artworkUrl` is available) and `border-t border-white/[0.08]`.
- Top header bar inside the overlay:
  - Status label (`지금 재생 중` / `LRC 싱크` badge when synced)
  - Quick switch button to `재생목록` (`onOpenQueue`)
  - `가사 수정` button (opens `EditMetadataModal`)
  - Close button (`X` / `ChevronDown`)
- Responsive 2-column body:
  - **Desktop (`lg:` / `md:`)**:
    - Left column: Large `TrackArtwork`, title, artist, album / year / genre metadata chips, and action buttons (`가사 수정`).
    - Right column: `LyricsViewer` occupying full height with vertical scroll.
  - **Mobile (`< md`)**:
    - Compact top track header (small artwork, title, artist, album) + full-height `LyricsViewer` below.

### 3.3 `lrcParser.ts`
- Pure functions:
  - `parseLyrics(raw: string | null | undefined): ParsedLyrics`:
    - Returns `{ mode: 'empty' }` if blank/null.
    - Parses LRC lines (`[mm:ss(.xx|xxx)]` with optional multiple timestamps per line and optional `[offset:+/-ms]` tag).
    - Ignores standard ID3/LRC header tags (`[ti:]`, `[ar:]`, `[al:]`, `[au:]`, `[length:]`, `[by:]`, `[re:]`, `[ve:]`).
    - If at least one valid timestamped line exists (and non-empty lyrics or instrumental marker lines), sorts lines by `timeSec` ascending and returns `{ mode: 'synced', lines }`.
    - Otherwise strips any stray empty whitespace and returns `{ mode: 'plain', lines: raw.split(/\r?\n/) }`.
  - `findActiveLineIndex(lines: SyncedLyricLine[], currentTime: number): number`:
    - Returns the index of the last line with `line.timeSec <= currentTime + 0.05`, or `-1` before the first line.

### 3.4 `LyricsViewer.tsx`
- **Loading state**: Clean multi-line skeleton matching the dark Linear surface.
- **Error state**: Error notice with `다시 시도` button calling `refetch()`.
- **Empty state**: Icon + `"등록된 가사가 없습니다"` + primary/secondary CTA `"가사 입력하기"` opening `EditMetadataModal`.
- **Plain mode**: Cleanly spaced verse lines (`whitespace-pre-wrap`, stanza gaps for blank lines) with comfortable reading width.
- **Synced mode**:
  - Highlights `activeLineIndex` (`text-white font-semibold`), dims past lines softly and upcoming lines slightly.
  - Clicking any line triggers `onSeek(line.timeSec)` and resumes auto-scroll.
  - Auto-scrolls active line to `'center'` via `scrollIntoView({ behavior: 'smooth', block: 'center' })` unless the user manually scrolled (`wheel` / `touchmove` / pointer scrollbar drag).
  - While auto-scroll is paused, shows a floating `"현재 재생 위치로"` pill button at the bottom of the lyrics container; re-enables automatically after clicking it or switching tracks.

### 3.5 `EditMetadataModal.tsx` & `TrackArtwork.tsx`
- `EditMetadataModal.tsx`: Update `queryClient.setQueryData(['music-file', updated.id], updated)` on save so cached single-track detail reflects edited lyrics immediately.
- `TrackArtwork.tsx`: Use `cn(...)` so large custom dimensions (`className="w-48 h-48 md:w-64 md:h-64 rounded-2xl"`) override default `sizeClasses` predictably.

---

## 4. Verification Plan
- Static checks:
  - `pnpm --dir frontend exec tsc --noEmit`
  - `pnpm --dir frontend run lint`
  - `pnpm --dir frontend run format:check`
  - `pnpm --dir frontend run build`
- Behavioral verification:
  - Verify `lrcParser.ts` against standard LRC, multi-timestamp LRC, `[offset:]`, instrumental blank lines, and plain lyrics.
  - Verify empty lyrics -> `가사 입력하기` -> save -> immediate display & `playerStore.currentTrack` update.
  - Verify drawer mutual exclusion (`queue` <-> `lyrics`), `Escape` close, and `popstate` mobile back behavior.
