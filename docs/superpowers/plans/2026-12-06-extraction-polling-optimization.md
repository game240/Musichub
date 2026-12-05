# Extraction Polling Optimization Implementation Plan

- [x] Cut feature branch `feat/extraction-polling-optimization` from `dev`
- [x] Write design specification (`docs/superpowers/specs/2026-12-06-extraction-polling-optimization-design.md`)
- [x] Database: Add `V8__add_extraction_job_user_indexes.sql`
  - [x] Add `idx_extraction_job_user_created` on `(user_id, created_at DESC)`
  - [x] Add partial index `idx_extraction_job_user_active` on `(user_id, status)` for active statuses
- [x] Backend: Update `ExtractionJobRepository.kt`
  - [x] Add `LEFT JOIN FETCH j.musicFile` to `findByIdAndUserId` and `findAllByUserIdOrderByCreatedAtDesc`
  - [x] Add `findActiveByUserIdOrderByCreatedAtDesc` for lightweight active-job polling
- [x] Backend: Update `ExtractionController.kt` and tests
  - [x] Add `GET /api/extractions/active` endpoint
  - [x] Add unit test in `ExtractionControllerTest.kt`
  - [x] Run `./gradlew test`
- [x] Frontend: Update `extractionApi.ts` and `ExtractionPage.tsx`
  - [x] Add `extractionApi.listActiveExtractions()`
  - [x] Separate `['extractions']` (history, no interval) and `['extractions', 'active']` (`3000ms` conditional polling)
  - [x] Merge active updates onto history list and trigger single history/library refresh + toast on job completion/failure
  - [x] Run `pnpm --dir frontend run build` and `pnpm --dir frontend run lint`
- [ ] Propose commit message and merge into `dev` with `--no-ff` after user approval
