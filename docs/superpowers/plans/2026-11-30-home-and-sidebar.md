# Home Dashboard & Responsive Sidebar Navigation Implementation Plan

- **Date:** 2026-11-30
- **Topic:** Introducing Home Dashboard (`/`), Dedicated Library View (`/library`), Responsive Sidebar Navigation, and Interactive Vinyl Crate Card
- **Branch:** `feat/home-and-sidebar`

---

## Task Checklist

- [x] **Phase 1: AppSidebar Organism & AppLayout Evolution**
  - [x] Create `frontend/src/components/organisms/AppSidebar.tsx` with navigation links (Home, Library, YouTube Extraction, Admin), Quota Indicator, and User Profile.
  - [x] Update `frontend/src/components/templates/AppLayout.tsx` to support left sidebar (desktop persistent, mobile slide-over drawer via hamburger toggle).
  - [x] Verify clean, domain-agnostic props and responsive drawer behavior.

- [x] **Phase 2: App.tsx Routing & State Management**
  - [x] Extend `AppRoute` union type to include `'home'` and `'library'`.
  - [x] Map `/` to `'home'` when authenticated, and `/library` / `/tracks` to `'library'`.
  - [x] Add navigation callbacks: `navigateToHome`, `navigateToLibrary`, etc.
  - [x] Connect sidebar and header route triggers to active state.

- [x] **Phase 3: Home Dashboard Components (`pages/home/`)**
  - [x] Create `frontend/src/components/pages/home/cards/VinylCollectionCard.tsx` with realistic vinyl record animation, overlapping album covers, and track count.
  - [x] Create `frontend/src/components/pages/home/cards/HomePlaylistsPlaceholder.tsx` for curated playlist cards.
  - [x] Create `frontend/src/components/pages/home/HomePage.tsx` implementing the Bento grid (`[span 2]` Recently Played, `[span 1]` Playlists, `[span 1]` Vinyl Collection Card).
  - [x] Connect playback actions to `usePlayerStore` and TanStack queries.

- [x] **Phase 4: LibraryPage Cleanup**
  - [x] Streamline `frontend/src/components/pages/library/LibraryPage.tsx` so the track table occupies full vertical real estate without the top recent-tracks cards.
  - [x] Maintain batch actions, upload modal, search, and tag sync features.

- [x] **Phase 5: Verification & Quality Checks**
  - [x] Run `npm --prefix frontend run build` to verify TypeScript compile and Vite bundling.
  - [x] Run `npm --prefix frontend run lint` to enforce ESLint rules.
  - [x] Run `npm --prefix frontend run format:check` to ensure consistent code styling.
