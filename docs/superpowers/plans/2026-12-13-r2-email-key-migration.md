# R2 Email-Based Storage Key & Object Migration Implementation Plan

- **Date:** 2026-12-13
- **Spec:** [2026-12-13-r2-email-key-migration-design.md](file:///host-home/projects/Musichub/docs/superpowers/specs/2026-12-13-r2-email-key-migration-design.md)
- **Status:** Implemented (Option A + DELETED Cleanup Applied; Backend `./gradlew test` Pending JDK Environment)

---

## 1. Decision Required Before Starting

1. **Folder stability preference:**
   - **Option A (Selected):** Use normalized `user.email` directly (immutable since `fix: preserve initial user email on Google login`, no DB schema change).
2. **Legacy `DELETED` rows:**
   - **Cleanup Selected:** Delete `MusicFileStatus.DELETED` DB rows, recalculate `user.storageUsedBytes`, and delete leftover R2 objects.

---

## 2. Implementation Milestones

### Milestone 1: Storage Key Builder & S3 Copy Support
- [x] Create `backend/src/main/kotlin/com/musichub/backend/domain/storage/StorageKeyBuilder.kt`:
  - `userFolder(user: User)` (sanitized lowercase email)
  - `audioKey(user: User, extension: String)`
  - `artworkKey(user: User, extension: String)`
  - `rewriteLegacyKey(user: User, existingKey: String)`
  - `isOwnedKey(user: User, storageKey: String)`
- [x] Extend `StorageService.kt` and `CloudflareR2StorageService.kt`:
  - Add `copyObject(sourceKey: String, destinationKey: String)` using `S3Client.copyObject`.
  - Add `exists(key: String): Boolean` (handling `NoSuchKeyException` and 404 `S3Exception` cleanly).

### Milestone 2: Replace All 8 Hardcoded Key Sites
- [x] `MusicFileService.kt`:
  - Inject `StorageKeyBuilder`.
  - Update `initiateDirectUpload` to load `User` and generate email-based `storageKey`.
  - Update `completeDirectUpload` to verify `storageKeyBuilder.isOwnedKey(user, storageKey)` and generate email-based `artworkKey`.
  - Update `uploadViaProxy` to use `StorageKeyBuilder`.
- [x] `ExtractionService.kt`:
  - Inject `StorageKeyBuilder`.
  - Update `processJobAsync` to use `storageKeyBuilder.audioKey(job.user, "mp3")` and `artworkKey(job.user, "jpg")`.
- [x] `AudioEditorService.kt`:
  - Inject `StorageKeyBuilder`.
  - Capture `userEmail` into `PreparedAudioRenderContext` during `startEditJob`.
  - Update `uploadRenderedFileToR2` and `duplicateArtworkIfPresent` to use `StorageKeyBuilder`.

### Milestone 3: Existing R2 Object Migration Service & Admin Endpoint
- [x] Add `findLegacyOrDeletedStorageCandidates(pageable: Pageable)` in `MusicFileRepository.kt`.
- [x] Create `StorageMigrationService.kt` in `backend/src/main/kotlin/com/musichub/backend/domain/storage/`:
  - `migrateLegacyKeys(dryRun: Boolean, limit: Int): StorageMigrationResultDto`
  - Handles `DELETED` cleanup (DB delete + `storageUsedBytes` recalc + post-commit R2 delete) and legacy key migration (`exists` -> `copyObject` -> DB update -> post-commit `delete(oldKey)`).
- [x] Create `AdminStorageController.kt` (`@RequestMapping("/api/admin/storage")`, `@PreAuthorize("hasRole('ADMIN')")`):
  - `POST /api/admin/storage/migrate-keys` with `dryRun` (default `true`) and `limit` (default `100`).

### Milestone 4: Unit Tests & Verification
- [x] Add `StorageKeyBuilderTest.kt`.
- [x] Add `CloudflareR2StorageServiceTest.kt` cases for `copyObject` and `exists`.
- [x] Add `StorageMigrationServiceTest.kt`.
- [x] Add `MusicFileDirectUploadTest.kt` and update `AudioEditorServiceTest.kt` and `ExtractionServiceTest.kt`.
- [ ] Run `./gradlew test` in JDK 21 environment (not executed in current sandbox because Java/JDK is not installed).

---

## 3. PROD Execution Runbook (After Merge & Deploy)

1. Deploy updated backend to PROD (new uploads/extractions/edits now write to `users/{email}/...`).
2. Preview migration with Admin JWT (`dryRun=true`):
   `POST /api/admin/storage/migrate-keys?dryRun=true&limit=500`
3. Execute migration in batches (`dryRun=false`):
   `POST /api/admin/storage/migrate-keys?dryRun=false&limit=100` (repeat until `migratedCount == 0` / `scannedCount == 0`).
4. Verify in app (playback, album artwork, download, audio editor) and in Cloudflare R2 Dashboard (`users/{email}/` folders populated, legacy `users/{id}/` folders removed).
