# Extraction Polling Optimization Design

## 1. Overview

Currently, while any audio extraction job is active, `ExtractionPage` polls `GET /api/extractions` (`listMyExtractions`) every `2000ms`, fetching and serializing the user's entire extraction history on every tick. Additionally:
1. `V1__init.sql` defines an index only on `(status, scheduled_at)` for scheduler polling, leaving `(user_id, created_at DESC)` and user-scoped active status lookups unindexed.
2. `ExtractionJobRepository.findAllByUserIdOrderByCreatedAtDesc` and `findByIdAndUserId` do not `LEFT JOIN FETCH j.musicFile`, risking N+1 queries or `LazyInitializationException` under `spring.jpa.open-in-view: false` when `ExtractionJobDto.from` reads `entity.musicFile` metadata.

This design splits history loading from active-job polling, optimizes the underlying SQL/JPA queries, and adjusts the active polling interval to `3000ms`.

---

## 2. Goals & Non-Goals

### Goals
- Add PostgreSQL indexes on `extraction_job` for user history ordering and user-scoped active job filtering.
- Eliminate lazy-loading / N+1 issues on `ExtractionJob.musicFile` via `LEFT JOIN FETCH`.
- Provide a lightweight `GET /api/extractions/active` endpoint returning only active jobs (`PENDING`, `DOWNLOADING`, `CONVERTING`, `UPLOADING`) without unnecessary joins.
- Update `ExtractionPage` to poll `/api/extractions/active` every `3000ms` only while active jobs exist, overlay live active status/progress onto cached history jobs, and refetch `/api/extractions` once when an active job transitions out of active state.

### Non-Goals
- Changing transport from HTTP polling to SSE or WebSockets.
- Adding pagination UI to `ExtractionHistoryTable`.

---

## 3. Architecture & Changes

### 3.1 Database: `V8__add_extraction_job_user_indexes.sql`
```sql
CREATE INDEX IF NOT EXISTS idx_extraction_job_user_created
    ON extraction_job(user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_extraction_job_user_active
    ON extraction_job(user_id, status)
    WHERE status IN ('PENDING', 'DOWNLOADING', 'CONVERTING', 'UPLOADING');
```

### 3.2 Backend

#### `ExtractionJobRepository.kt`
- Update `findByIdAndUserId` with `LEFT JOIN FETCH j.musicFile`.
- Update `findAllByUserIdOrderByCreatedAtDesc` with `LEFT JOIN FETCH j.musicFile`.
- Add `findActiveByUserIdOrderByCreatedAtDesc(userId: Long, statuses: Collection<ExtractionJobStatus>): List<ExtractionJob>` querying only active rows without joining `music_file`.

#### `ExtractionController.kt`
- Define `ACTIVE_STATUSES` constant: `listOf(PENDING, DOWNLOADING, CONVERTING, UPLOADING)`.
- Add `@GetMapping("/active")` (`listActiveExtractions`) calling `findActiveByUserIdOrderByCreatedAtDesc(user.id, ACTIVE_STATUSES)` and mapping each entity with `ExtractionJobDto.from(it, extractionService.getProgressPercent(it))`.
- Keep `GET /api/extractions` returning the user's full history (now with `LEFT JOIN FETCH j.musicFile`).

### 3.3 Frontend

#### `frontend/src/api/extractionApi.ts`
- Add `listActiveExtractions(): Promise<ExtractionJobDto[]>` calling `GET /extractions/active`.

#### `frontend/src/components/pages/extraction/ExtractionPage.tsx`
- Keep `['extractions']` query (`extractionApi.listMyExtractions()`) with `refetchInterval: false` (manual/event-driven refresh only).
- Add `['extractions', 'active']` query (`extractionApi.listActiveExtractions()`) with `refetchInterval`:
  - Returns `3000` when `activeJobsData` (or optimistic cache) contains any active status, otherwise `false`.
  - Runs once on mount so existing active jobs begin polling immediately, and stops automatically when empty.
- Merge `activeJobsData` over `historyJobs` via `useMemo` (by `job.id`) so `displayedJob`, `activeJobs`, and `ExtractionHistoryTable` rows reflect live `status` and `progressPercent` without refetching the full history.
- Track active IDs from `['extractions', 'active']` in `prevActiveJobIdsRef`:
  - Ignore jobs explicitly cancelled locally (`cancelledJobIdsRef`) so cancellation does not trigger spurious completion/failure toasts.
  - When a previously active ID disappears from `activeJobsData`, invalidate `['extractions']` once, mark those IDs in `pendingFinishCheckIdsRef`, and once the updated `historyJobs` arrives, emit the completion/failure toast and invalidate `['music-files']` and `['user-me']`.
- Synchronize both `['extractions']` and `['extractions', 'active']` caches in `createJobMutation.onSuccess` and `cancelJobMutation.onSuccess`, and trigger `refetchActive()` alongside `refetch()` on the manual refresh button.

---

## 4. Verification Plan
1. **Backend**:
   - Update `ExtractionControllerTest` for `GET /api/extractions/active`.
   - Update `ExtractionServiceTest` / repository query verification if needed.
   - Run `./gradlew test`.
2. **Frontend**:
   - Run `pnpm --dir frontend run build` and `pnpm --dir frontend run lint`.
