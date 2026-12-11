# YouTube Search via yt-dlp Design

## 1. Overview

Currently, Musichub's extraction page (`ExtractionPage`) only accepts direct YouTube video URLs (`youtube.com/watch?v=...`, `youtu.be/...`, `music.youtube.com/...`, `youtube.com/shorts/...`). Users have to leave Musichub, open YouTube in another browser tab/window, search for a track, copy its URL, and paste it back into `ExtractionInputCard`.

### Solution Summary
Add an in-app YouTube search flow backed by the existing `yt-dlp` binary already installed in the backend container:
- **Backend**: Add `GET /api/extractions/search?q={query}&limit={limit}` under `ExtractionController` (`ADMIN` / `DOWNLOADER` roles), backed by `YouTubeSearchService` (validation, per-user Caffeine rate limiting, Caffeine query cache, concurrency semaphore) and `MediaExtractor.searchVideos` (`yt-dlp --flat-playlist --dump-single-json "ytsearch{limit}:{query}"`).
- **Frontend**: Upgrade `ExtractionInputCard` into a smart unified input supporting both direct YouTube URLs and text search queries, with an inline collapsible search result list, optional YouTube embed preview (`youtube-nocookie.com/embed/{videoId}`), duration/live extractability badges, and one-click extraction queueing.

---

## 2. Goals & Non-Goals

### Goals
- Allow `ADMIN` and `DOWNLOADER` users to search YouTube directly from `/extractions` without external API keys or quota management.
- Reuse the existing `yt-dlp` runtime and `MediaExtractor` error-handling patterns.
- Protect the server and upstream YouTube IP reputation via explicit search submission (no keystroke autocomplete flooding), per-user rate limiting, Caffeine result caching, and bounded subprocess concurrency.
- Surface extractability constraints upfront in search results (`isLive`, `durationSeconds > 1800` matching `MediaExtractor`'s 30-minute filter).
- Allow extracting multiple tracks from one search session without clearing the result list on the first click.

### Non-Goals
- Keystroke-by-keystroke live autocomplete against YouTube (`yt-dlp` process startup takes ~1–3s, so searches run only on submit).
- Integrating YouTube Data API v3 or third-party scraping libraries.
- Supporting playlist batch extraction from search results.

---

## 3. Architecture & Changes

### 3.1 Backend Changes

#### `YouTubeSearchResultDto` (in `ExtractionController.kt` or `MediaExtractor.kt`)
```kotlin
data class YouTubeSearchResultDto(
    val videoId: String,
    val title: String,
    val channel: String?,
    val durationSeconds: Long?,
    val thumbnailUrl: String?,
    val url: String,
    val isLive: Boolean = false
)
```

#### `MediaExtractor.kt`
- Add `searchVideos(query: String, limit: Int = 10): List<YouTubeSearchResultDto>`:
  - Runs `yt-dlp --flat-playlist --dump-single-json --no-warnings --skip-download "ytsearch$boundedLimit:$sanitizedQuery"` via `ProcessBuilder` (argument list, no shell interpolation).
  - Applies a `20`-second timeout (`TimeUnit.SECONDS`); forcibly terminates the process and throws `TimeoutException` on timeout.
  - Parses JSON output via `internal fun parseSearchResultsJson(jsonOutput: String): List<YouTubeSearchResultDto>`:
    - Reads `entries` array from the root JSON object.
    - Filters out non-video playlist/channel entries (`ie_key == "YoutubeTab"` or `_type == "playlist"` with non-video URLs) and entries missing `id` or `title`.
    - Extracts `channel` (falling back to `uploader`), `duration` (`Long?`), `isLive` (`live_status` in `["is_live", "is_upcoming"]` or `is_live == true`), `thumbnailUrl` (last/highest-res entry in `thumbnails` or `thumbnail`, falling back to `https://i.ytimg.com/vi/$videoId/hqdefault.jpg`), and canonical `url` (`https://www.youtube.com/watch?v=$videoId`).
  - Maps non-zero exit codes to user-friendly error messages (e.g., YouTube 429 / bot verification -> `"YouTube 요청 제한이 발생했습니다. 잠시 후 다시 시도하거나 영상 URL을 직접 입력해주세요."`).

#### `YouTubeSearchService.kt`
- Dependencies: `MediaExtractor`, `RateLimiterService`.
- Query validation & normalization:
  - Collapse whitespace and trim; reject blank (`IllegalArgumentException("검색어를 입력해주세요.")`) or length > 100 (`IllegalArgumentException("검색어는 100자 이내로 입력해주세요.")`).
  - Clamp `limit` to `1..10` (default `10`).
- Rate limiting:
  - Per-user limit via `RateLimiterService.tryAcquire("ratelimit:youtube-search:$userId", 20, Duration.ofMinutes(1))`; throws `RateLimitExceededException` when exceeded.
- Caching:
  - Caffeine `Cache<String, List<YouTubeSearchResultDto>>` keyed by `"${normalizedQuery.lowercase()}|$boundedLimit"` with `maximumSize(500)` and `expireAfterWrite(Duration.ofMinutes(10))`.
- Concurrency protection:
  - `Semaphore(4)` (`tryAcquire(3, TimeUnit.SECONDS)`) around `mediaExtractor.searchVideos(...)` to prevent excessive concurrent Python/yt-dlp processes; throws `IllegalStateException` if saturated.

#### `ExtractionController.kt`
- Inject `YouTubeSearchService`.
- Add `@GetMapping("/search")`:
  ```kotlin
  @GetMapping("/search")
  fun searchYoutube(
      @AuthenticationPrincipal user: UserPrincipal,
      @RequestParam("q") query: String,
      @RequestParam("limit", defaultValue = "10") limit: Int
  ): ResponseEntity<List<YouTubeSearchResultDto>>
  ```
  Inherits `@PreAuthorize("hasAnyRole('ADMIN', 'DOWNLOADER')")`.

### 3.2 Frontend Changes

#### `frontend/src/types/extraction.ts`
- Add `YouTubeSearchResultDto` interface matching backend response.

#### `frontend/src/api/extractionApi.ts`
- Add `searchYoutube(query: string, limit = 10): Promise<YouTubeSearchResultDto[]>` calling `GET /extractions/search`.

#### `frontend/src/components/pages/extraction/ExtractionInputCard.tsx` & `ExtractionSearchResults.tsx`
- Change `<input type="url">` in `ExtractionInputCard` to `<input type="text">` accepting either a YouTube URL or a search keyword.
- Input mode detection:
  - Matches `YOUTUBE_REGEX` -> action button shows `"음원 추출"` (`Download` icon) and submits extraction directly.
  - Starts with `http://` or `https://` without matching `YOUTUBE_REGEX` -> shows inline URL validation error.
  - Any other non-empty text -> action button shows `"YouTube 검색"` (`Search` icon) and runs `extractionApi.searchYoutube(trimmed)`.
- Add `ExtractionSearchResults.tsx` rendered inside `ExtractionInputCard` when search results, loading skeleton, empty state, or search error are active:
  - Displays thumbnail with duration/`LIVE` badge, title, channel name, extractability warning (`30분 초과` / `라이브`), inline YouTube embed preview toggle (`https://www.youtube-nocookie.com/embed/{videoId}?autoplay=1`), and one-click `[추출]` button.
  - Tracks `activeSourceUrls` (from `ExtractionPage` active jobs) and recently requested URLs in the current search panel to show `"진행 중"` / `"요청됨"` feedback without dismissing the search results.

---

## 4. Verification Plan

1. **Backend Unit Tests**:
   - `MediaExtractorTest`: test `parseSearchResultsJson` (normal video entries, fallback `uploader`/`hqdefault.jpg`, channel/playlist entry filtering, `isLive` detection, malformed/empty entries).
   - `YouTubeSearchServiceTest`: test validation (blank, >100 chars), limit clamping, rate limiting (`RateLimitExceededException`), Caffeine cache hit avoiding duplicate `MediaExtractor` calls, and concurrency saturation.
   - `ExtractionControllerTest`: test `GET /api/extractions/search` delegation.
   - Run `./gradlew test`.
2. **Frontend Checks**:
   - Run `pnpm --dir frontend run build`, `pnpm --dir frontend run lint`, and Prettier check on modified/new files.
