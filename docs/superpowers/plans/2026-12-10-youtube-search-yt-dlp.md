# YouTube Search via yt-dlp Implementation Plan

- **Date:** 2026-12-10
- **Spec:** [docs/superpowers/specs/2026-12-10-youtube-search-yt-dlp-design.md](file:///host-home/projects/Musichub/docs/superpowers/specs/2026-12-10-youtube-search-yt-dlp-design.md)
- **Status:** Implemented (Backend Gradle Tests & Frontend Build/Lint/Changed-File Prettier Verified)

---

## 1. Execution Rules

- `AGENTS.md`: Keep `atoms/` / `molecules/` / `organisms/` domain-agnostic; place extraction-specific UI components inside `frontend/src/components/pages/extraction/`.
- Follow `docs/frontend-verification-guide.md` (`curly: ['error', 'all']`, Prettier formatting).
- Do not commit, merge, or push without explicit permission.

---

## 2. Milestones

### Milestone 1: Backend YouTube Search (`yt-dlp ytsearch`)
- [x] Add `YouTubeSearchResultDto` and `MediaExtractor.searchVideos(query, limit)` + `parseSearchResultsJson(json)` in `MediaExtractor.kt`.
- [x] Add `YouTubeSearchService.kt` with query normalization/validation, `RateLimiterService` (20 req/min/user), Caffeine cache (10 min TTL, 500 entries), and `Semaphore(4)` concurrency cap.
- [x] Add `GET /api/extractions/search` in `ExtractionController.kt`.

### Milestone 2: Backend Unit Tests
- [x] Add `parseSearchResultsJson` tests in `MediaExtractorTest.kt`.
- [x] Add `YouTubeSearchServiceTest.kt`.
- [x] Update `ExtractionControllerTest.kt` for `/search` endpoint.
- [x] Run `./gradlew test` in `backend/`.

### Milestone 3: Frontend Search & Preview UI
- [x] Add `YouTubeSearchResultDto` in `frontend/src/types/extraction.ts`.
- [x] Add `searchYoutube` in `frontend/src/api/extractionApi.ts`.
- [x] Create `ExtractionSearchResults.tsx` in `frontend/src/components/pages/extraction/`.
- [x] Update `ExtractionInputCard.tsx` and `ExtractionPage.tsx` for unified URL/search input, inline results, embed preview, and one-click extraction.

### Milestone 4: Verification
- [x] Run `pnpm --dir frontend run build`
- [x] Run `pnpm --dir frontend run lint`
- [x] Run Prettier check on changed frontend files
- [x] Update plan status and summarize results
