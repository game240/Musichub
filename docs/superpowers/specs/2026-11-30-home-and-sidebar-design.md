# Home Dashboard & Responsive Sidebar Navigation Design Specification

- **Date:** 2026-11-30
- **Topic:** Introducing Home Dashboard (`/`), Dedicated Library View (`/library`), Responsive Sidebar Navigation, and Interactive Vinyl Crate Card
- **Target:**
  - `frontend/src/App.tsx`
  - `frontend/src/components/templates/AppLayout.tsx`
  - `frontend/src/components/organisms/AppSidebar.tsx`
  - `frontend/src/components/pages/home/HomePage.tsx`
  - `frontend/src/components/pages/home/cards/VinylCollectionCard.tsx`
  - `frontend/src/components/pages/home/cards/HomePlaylistsPlaceholder.tsx`
  - `frontend/src/components/pages/library/LibraryPage.tsx`
- **Status:** Approved

---

## 1. Overview & Problem Statement

Currently, MusicHub acts primarily as a single-page data table:
1. When authenticated users log in, they immediately land on `LibraryPage`, which renders a large table of all files.
2. Recent playback UI ("최근 들은 곡") currently sits at the top of the track table, pushing the main track rows down and cluttering the library screen.
3. Adding additional navigation buttons to the top bar creates visual noise and becomes unmanageable on mobile viewports.
4. As the service expands (YouTube Extraction, Admin, Playlists, Playback History), the app needs a clear, hierarchy-driven navigation system that separates **"Listening & Discovery" (Home)** from **"File & Metadata Management" (Library)**.

---

## 2. Key Architecture & Design Decisions

### 2.1 Route & View Hierarchy
- **`/` (Home Dashboard)**:
  - First screen seen upon login.
  - Dedicated to quick-start listening, playback history, playlists, and collection overview.
- **`/library` (All Tracks / Collection)**:
  - Dedicated music management workspace.
  - Contains full search, track table, batch selection/editing/downloads, upload modal, and tag sync.
  - Free from top banner clutter, maximizing vertical view for tracks.
- **`/extractions`**: YouTube Audio Extraction (for authorized roles).
- **`/admin/users`**: User role & storage administration (ADMIN only).

### 2.2 Bento-Style Home Dashboard Grid Layout
The Home view adopts an analog-inspired, music-first Bento grid:
```text
┌────────────────────────────────────────────────────────┐
│  [span 2]  최근 재생한 곡 (Recently Played)             │
│  - Wide 2-row compact grid of recent tracks            │
│  - Quick one-click play & queue actions                │
├───────────────────────────┬────────────────────────────┤
│  [span 1] 내 플레이리스트  │  [span 1] 전체 음원 컬렉션 │
│  (Playlists Placeholder)  │  (The Vinyl Box Card)      │
│  - Curated mix cards      │  - Realistic LP + Art fan  │
│  - Mood / theme playlists │  - Direct jump to /library │
└───────────────────────────┴────────────────────────────┘
```

- **Top `[col-span-2]` (Recently Played)**:
  - Ample width allows 6–8 tracks to be displayed in a clean 2-row grid without truncation.
  - Immediate satisfaction of the user's primary intent: "Resume what I was listening to."
- **Bottom-Left `[col-span-1]` (My Playlists - Placeholder)**:
  - Elegant cards for user playlists (e.g., "즐겨찾기", "새벽 드라이브 믹스", "집중 연주곡").
  - Visually demonstrates upcoming playlist capabilities with hover play cues.
- **Bottom-Right `[col-span-1]` (Vinyl Collection Card - The Library Jump)**:
  - Tactile square card replacing generic SaaS buttons.
  - Realistic vinyl (LP) record subtly peeking out from the right of an album sleeve, layered with 2–3 overlapping tilted album covers.
  - Interactive micro-animation: on hover, the vinyl disc slides out slightly and slowly rotates while covers float up.
  - Displays total track count and storage summary with an unambiguous call-to-action (`전체 보관함 둘러보기 →`).
  - Clicking navigates directly to `/library`.

### 2.3 Responsive Sidebar Navigation
- **Desktop ($\ge 1024\text{px}$ / `lg`)**:
  - Persistent left sidebar (width: 240px) integrated into `AppLayout`.
  - Brand header, navigation links (Home, All Tracks, Extractions, Admin), storage quota indicator, and user profile.
  - Keeps the top of the main content clear and spacious.
- **Mobile & Tablet ($< 1024\text{px}$)**:
  - Top header retains brand logo and adds a left `Menu` (hamburger) toggle.
  - Clicking the menu slides in a modern sheet drawer (`Drawer Sidebar`) from the left over a dark backdrop.
  - Bottom `GlobalPlayer` dock remains undisturbed and accessible at all times.

---

## 3. Component Hierarchy & AGENTS.md Conformance

```text
frontend/src/
├── components/
│   ├── templates/
│   │   └── AppLayout.tsx               (Updated: slots for sidebar & responsive mobile drawer)
│   ├── organisms/
│   │   └── AppSidebar.tsx              (Shared navigation organism: links, quota, user profile)
│   ├── pages/
│   │   ├── home/                       (New screen folder)
│   │   │   ├── HomePage.tsx            (Home screen entry, queries tracks & recent tracks)
│   │   │   └── cards/
│   │   │       ├── VinylCollectionCard.tsx       (Interactive vinyl + album art fan-out card)
│   │   │       └── HomePlaylistsPlaceholder.tsx  (Curated playlist mockup cards)
│   │   └── library/
│   │       └── LibraryPage.tsx         (Cleaned up: focus purely on track table & actions)
```

- Strict adherence to AGENTS.md:
  - Shared UI (`templates/AppLayout`, `organisms/AppSidebar`) imports zero domain-specific page code.
  - Screen private components stay inside `pages/home/cards/`.
  - Dependency direction is strictly one-way: `pages/home/*` $\rightarrow$ `organisms` $\rightarrow$ `molecules` $\rightarrow$ `atoms`.

---

## 4. Verification & Criteria

1. **Routing**:
   - Authenticated `/` renders `HomePage`.
   - `/library` renders `LibraryPage`.
   - Browser back/forward properly syncs route states without page refresh.
2. **Vinyl Card Interaction**:
   - Displays real library track count.
   - Smooth hover animation (LP slide & rotation).
   - Clicking routes cleanly to `/library`.
3. **Sidebar**:
   - Desktop: Persistent left sidebar, active link highlighting.
   - Mobile: Hamburger button smoothly toggles drawer; clicking any link closes drawer and navigates.
4. **Build & Quality**:
   - `npm --prefix frontend run build` succeeds without TS errors.
   - `npm --prefix frontend run lint` passes without warnings.
