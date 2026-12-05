# Extraction Real Progress Design

## 1. Overview

In the YouTube audio extraction page (`ExtractionPage`), switching the focused item in `ExtractionHistoryTable` resets the progress bar percentage back to the beginning of the job's current stage (e.g., `1%`, `15%`, `55%`, `85%`). Navigating away from `/extractions` and returning, or refreshing the page, exhibits the same reset behavior.

### Root Cause
1. **No server-side progress percentage**: Neither `ExtractionJob` nor `ExtractionJobDto` exposes a `progressPercent` field—only coarse `ExtractionJobStatus` values (`PENDING`, `DOWNLOADING`, `CONVERTING`, `UPLOADING`, `COMPLETED`, `FAILED`, `CANCELLED`).
2. **Client-side timer inside ephemeral card state**: `ExtractionActiveJobCard` simulates progress locally using `useState(1)` and a `useEffect` `setInterval` bounded by `getMinPercentForStatus(job.status)`.
3. **Remount on job switch**: `ExtractionPage` renders `<ExtractionActiveJobCard key={displayedJob.id} ... />`. Whenever `focusedJobId` changes, React unmounts the previous card and mounts a fresh instance, resetting `progressPercent` to `1` and falling back to `getMinPercentForStatus(job.status)`.
4. **Delayed `CONVERTING` transition**: `MediaExtractor.extractAudio` executes both download and FFmpeg MP3 conversion in a single `yt-dlp` invocation while the job remains in `DOWNLOADING`; `ExtractionService` currently only switches status to `CONVERTING` after `yt-dlp` has already finished, right before `metadataReader.read(audioFile)`.

### Solution Summary
Move progress tracking to the backend as the single source of truth:
- Parse `yt-dlp` stdout progress lines (`[download]`) and post-processing stage transitions (`[ExtractAudio]`, `[Metadata]`, `[EmbedThumbnail]`) in `MediaExtractor`.
- Track upload bytes via a counting `InputStream` wrapper during R2 upload in `ExtractionService`.
- Interpolate the `CONVERTING` phase (`55%..83%`) smoothly on the backend using monotonic stage milestones plus elapsed conversion time (`convertingStartedAt`) so the bar never stalls or resets without requiring client-side timers.
- Expose `progressPercent` in `ExtractionJobDto` and render it directly in `ExtractionActiveJobCard`.

---

## 2. Goals & Non-Goals

### Goals
- Eliminate progress bar resets when switching between jobs, navigating between routes, or refreshing the browser.
- Report real download (`15%..54%`) and R2 upload (`85%..99%`) progress from the backend.
- Transition DB status to `CONVERTING` as soon as `yt-dlp` enters audio post-processing (`[ExtractAudio]`), and provide monotonic, time-smoothed progress (`55%..83%`) during FFmpeg conversion.
- Keep database write overhead minimal by storing high-frequency progress updates in an in-memory `ConcurrentHashMap` rather than writing every percentage tick to PostgreSQL.
- Remove client-side simulation timers from `ExtractionActiveJobCard`.

### Non-Goals
- Adding WebSocket/SSE push transport (the existing 2-second TanStack Query polling remains in place).
- Adding a `progress_percent` database column or Flyway migration (single-instance in-memory tracking matches existing `activeProcesses` and `cancelledJobIds` in `ExtractionService`).
- Parsing raw FFmpeg stderr frame timestamps; stage milestones + asymptotic elapsed-time interpolation in `55%..83%` are sufficient for conversion.

---

## 3. Architecture & Changes

### 3.1 Progress Scale & Monotonicity Rules

| Status | Range | Source |
| :--- | :--- | :--- |
| `PENDING` | `1%` | Status baseline |
| `DOWNLOADING` | `15%..54%` | `yt-dlp` `[download] X%` mapped via `15 + round(X * 0.39)` |
| `CONVERTING` | `55%..83%` | Milestone floors (`[ExtractAudio]=55`, `[Metadata]=68`, `[EmbedThumbnail]=76`, `metadataReader=82`) combined with asymptotic elapsed-time curve from `convertingStartedAt`, capped at `83` |
| `UPLOADING` | `85%..99%` | R2 audio stream bytes read mapped via `85 + round(bytesRead * 14 / fileSize)` (capped at `98` during audio upload, `99` during artwork upload) |
| `COMPLETED` | `100%` | Final status |
| `FAILED` / `CANCELLED` | `0%` | Terminal non-completed status (and tracker state cleaned up) |

**Asymptotic `CONVERTING` Interpolation Formula (Backend):**
```kotlin
val elapsedMs = Duration.between(convertingStartedAt, now).toMillis().coerceAtLeast(0L)
val timeEstimate = 55 + ((28.0 * elapsedMs) / (elapsedMs + 8000.0)).toInt()
val convertingPercent = maxOf(storedProgress, timeEstimate).coerceIn(55, 83)
```
Properties:
- Requires no background timer thread.
- Strictly monotonic across repeated `GET /api/extractions` polls, item switches, and page refreshes.
- Smoothly progresses (`~60%` at 2s, `~65%` at 5s, `~70%` at 10s, `~75%` at 20s) and never reaches `84%` or `85%` prematurely before `UPLOADING` starts.

---

### 3.2 Backend Changes

#### `MediaExtractor.kt`
- Add `--newline` and `--progress` flags to the `yt-dlp` command so download progress lines are flushed line-by-line to `stdout` even with `--print title`.
- Add an optional `ExtractionProgressListener` (or callbacks with a backwards-compatible 3-arg overload) on `extractAudio`:
  - `onDownloadProgress(percent: Double)`: triggered on `[download]\s+(\d+(?:\.\d+)?)%` lines.
  - `onPostProcessStage(stage: String)`: triggered on `[ExtractAudio]`, `[Metadata]`, `[ThumbnailsConvertor]`, `[EmbedThumbnail]` lines.
- Ensure `titleOutput` parsing continues ignoring all `[...]` prefixed lines so `--print title` extraction remains intact.

#### `ExtractionService.kt`
- Maintain in-memory progress state:
  - `jobProgressMap = ConcurrentHashMap<Long, Int>()`
  - `convertingStartedAtMap = ConcurrentHashMap<Long, Instant>()`
- Add `updateProgress(jobId: Long, percent: Int)` using `ConcurrentHashMap.merge` with `maxOf` to guarantee monotonic non-decreasing values.
- When `MediaExtractor` reports `[ExtractAudio]` for the first time on a job:
  - Transition status to `CONVERTING` via `extractionJobRepository.updateStatusIfActive(jobId, ExtractionJobStatus.CONVERTING, Instant.now())` (if not cancelled).
  - Record `convertingStartedAtMap.putIfAbsent(jobId, Instant.now())` and update progress floor to `55`.
- On `[Metadata]` / `[EmbedThumbnail]` milestones, raise progress floor to `68` / `76`; before `metadataReader.read(audioFile)`, raise floor to `82` (and ensure `CONVERTING` status/timestamp are set if `yt-dlp` skipped post-process markers).
- On `UPLOADING`, set progress floor to `85`, wrap `audioFile.inputStream()` in a `ProgressTrackingInputStream` (`FilterInputStream`) that updates `jobProgressMap` from `85..98` as bytes are consumed by `storageService.upload(...)`, and bump to `99` for artwork upload.
- Add `getProgressPercent(job: ExtractionJob): Int` (with optional `now: Instant = Instant.now()` for deterministic testing):
  - `COMPLETED` -> `100`
  - `FAILED` / `CANCELLED` -> `0`
  - `PENDING` -> `1`
  - `DOWNLOADING` -> `maxOf(jobProgressMap[job.id] ?: 15, 15).coerceAtMost(54)`
  - `CONVERTING` -> `maxOf(jobProgressMap[job.id] ?: 55, timeEstimate).coerceIn(55, 83)`
  - `UPLOADING` -> `maxOf(jobProgressMap[job.id] ?: 85, 85).coerceAtMost(99)`
- Clean up `jobProgressMap.remove(jobId)` and `convertingStartedAtMap.remove(jobId)` in `cancelJob` and `processJobAsync`'s `finally` block.

#### `ExtractionController.kt`
- Add `val progressPercent: Int` to `ExtractionJobDto`.
- Update `ExtractionJobDto.from(entity: ExtractionJob, progressPercent: Int = ...)` and pass `extractionService.getProgressPercent(job)` in:
  - `requestExtraction`
  - `getExtractionStatus`
  - `cancelExtraction`
  - `listMyExtractions`

---

### 3.3 Frontend Changes

#### `frontend/src/types/extraction.ts`
- Add `progressPercent: number;` to `ExtractionJobDto`.

#### `frontend/src/components/pages/extraction/ExtractionActiveJobCard.tsx`
- Remove local `progressPercent` `useState(1)`, `getMinPercentForStatus`, and the `useEffect` `setInterval` simulation.
- Compute `displayedPercent` directly from the server-provided `job.progressPercent` (forcing `100` when `job.status === 'COMPLETED'`, clamped `0..100`).
- Keep smooth CSS width transition (`transition-all duration-700 ease-out`) on the progress bar so 2-second poll updates animate cleanly.

#### `frontend/src/components/pages/extraction/ExtractionPage.tsx`
- Remove `key={displayedJob.id}` on `<ExtractionActiveJobCard>` so switching between rows in `ExtractionHistoryTable` updates the card props in place without remount fade-in flicker.

---

## 4. Verification Plan

1. **Backend Unit Tests**:
   - Add `MediaExtractorTest` covering `yt-dlp` line parsing (`[download]` percentages, `[ExtractAudio]` / `[Metadata]` / `[EmbedThumbnail]` stage triggers, and `--print title` isolation).
   - Update `ExtractionServiceTest` for `extractAudio` callback wiring and verify monotonic progress calculation across `PENDING`, `DOWNLOADING`, `CONVERTING` (time interpolation), `UPLOADING`, `COMPLETED`, and `CANCELLED` cleanup.
   - Update `ExtractionControllerTest` to verify `progressPercent` is populated from `extractionService.getProgressPercent(...)` in DTO responses.
   - Run `./gradlew test` in `backend/`.
2. **Frontend Type Check, Lint & Build**:
   - Run `pnpm run build` (`tsc -b && vite build`) and `pnpm run lint` in `frontend/`.
3. **Manual Verification Checklist**:
   - Start two extractions simultaneously, switch focus between them in `ExtractionHistoryTable`, and confirm neither job jumps back to its stage minimum (`1%`, `15%`, `55%`, `85%`).
   - Observe `CONVERTING` progressing smoothly between `55%` and `83%` without client-side timers.
   - Navigate to `/library` and back to `/extractions`, and refresh (`F5`), confirming progress persists accurately from the server.
