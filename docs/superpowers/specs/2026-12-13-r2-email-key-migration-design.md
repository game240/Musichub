# R2 Email-Based Storage Key & Object Migration Design

- **Date:** 2026-12-13
- **Prerequisite:** `V10__add_unique_users_email.sql` & `fix: enforce unique user email and auto-link verified Google accounts`
- **Status:** Implemented (Option A + DELETED Cleanup Selected)

---

## 1. Objective

1. Change all Cloudflare R2 object keys from numeric user IDs (`users/{userId}/audio/...`, `users/{userId}/artwork/...`) to normalized user emails (`users/{email}/audio/...`, `users/{email}/artwork/...`) so objects can be identified directly by email in the R2 Dashboard.
2. Safely migrate all existing R2 objects (`users/{userId}/...`) and `music_file` DB records (`storage_key`, `artwork_storage_key`) to the new email-based keys with zero downtime and idempotent rollback safety.

---

## 2. Key Format & Folder Policy

### 2.1 Target Key Format
- Audio: `users/{userFolder}/audio/{uuid}.{ext}`
- Artwork: `users/{userFolder}/artwork/{uuid}.{ext}`

### 2.2 Folder Source Decision (`user.email` vs `users.storage_prefix`)
- **Option A — Derive directly from `user.email` (Recommended for simplicity):**
  - `users.email` is now unique (`uq_users_email`, `uq_users_email_lower`) and normalized to lowercase.
  - Requires no new DB column or Flyway migration (`V11`).
  - Trade-off: If a Google user's primary email changes later, newly uploaded files go under the new email folder while previously uploaded files remain accessible via their saved `music_file.storage_key`.
- **Option B — Immutable `users.storage_prefix` column (`V11`):**
  - Store the sanitized initial email once at `User` creation (`V11` backfill for existing users).
  - Keeps all objects for a user under a single R2 folder even if their Google email changes later, at the cost of one extra column/migration.

### 2.3 Sanitization Rules (`StorageKeyBuilder`)
1. Normalize email: `email.trim().lowercase()`.
2. Keep S3/R2-safe characters (`[a-z0-9@._+-]`); replace any other character (including `/`, `\`, whitespace, control chars) with `_`.
3. Collapse/guard `..` segments to prevent path traversal.
4. Sanitize file extension (`[a-z0-9]`, fallback `mp3` for audio and `jpg` for artwork).
5. Enforce max length so full key never exceeds `music_file.storage_key` (`VARCHAR(500)`).

---

## 3. Architecture & Code Impact

### 3.1 Centralized `StorageKeyBuilder`
Create `backend/src/main/kotlin/com/musichub/backend/domain/storage/StorageKeyBuilder.kt`:
- `userFolder(user: User): String`
- `audioKey(user: User, extension: String): String`
- `artworkKey(user: User, extension: String): String`
- `rewriteLegacyKey(user: User, existingKey: String): String?` (rewrites `users/{user.id}/...` -> `users/{userFolder}/...` while keeping the original `{type}/{uuid}.{ext}` suffix)
- `isOwnedKey(user: User, storageKey: String): Boolean` (accepts `users/{userFolder}/...`, and optionally legacy `users/{user.id}/...` during rollover)

### 3.2 Replace All 8 Hardcoded Key Generation Sites
1. **`MusicFileService.kt`:**
   - `initiateDirectUpload` (L83): load `User`, build `audioKey(user, extension)`.
   - `completeDirectUpload` (L93, L113): validate `isOwnedKey(user, storageKey)`, build `artworkKey(user, artExt)`.
   - `uploadViaProxy` (L159, L180): build `audioKey` & `artworkKey`.
2. **`ExtractionService.kt`:**
   - `processJobAsync` (L288, L302): `job.user` is already eagerly fetched via `ExtractionJobRepository.findWithUserById`; use `audioKey(job.user, "mp3")` & `artworkKey(job.user, "jpg")`.
3. **`AudioEditorService.kt`:**
   - Capture `userEmail` (or `userFolder`) into `PreparedAudioRenderContext` during `startEditJob` (while `sourceFile` / `user` is loaded), so background `uploadRenderedFileToR2` (L422) and `duplicateArtworkIfPresent` (L634) require no extra lazy-load.

### 3.3 R2 Server-Side Copy (`StorageService` & `CloudflareR2StorageService`)
Add `copyObject(sourceKey: String, destinationKey: String)` and `exists(key: String): Boolean`:
- Uses AWS SDK `S3Client.copyObject` (server-side copy inside the same R2 bucket; no audio bytes streamed through backend).
- `CloudflareR2StorageService.delete(key)` already invalidates `presignedCache` for old keys.

---

## 4. Existing Data Migration Design

### 4.1 Rollout Order (Zero-Downtime)
1. **Deploy code first (Phase A):** New uploads, extractions, and edits immediately write to `users/{email}/...`. Existing `users/{id}/...` tracks continue playing/downloading normally because `music_file.storage_key` holds the exact key.
2. **Run Admin R2 Migration Endpoint (Phase B):**
   - `POST /api/admin/storage/migrate-keys?dryRun=true` (preview count & mappings)
   - `POST /api/admin/storage/migrate-keys?dryRun=false&limit=100` (execute in batches)
   - Protected by `@PreAuthorize("hasRole('ADMIN')")`.

### 4.2 Per-Track Idempotent Migration Algorithm
Query `music_file` joined with `users` (`JOIN FETCH m.user`) where `m.storageKey LIKE 'users/%'` and matches legacy `users/{user.id}/...` (for both `storageKey` and `artworkStorageKey`, including `ACTIVE` / `PROCESSING` / `ERROR` — skip or delete-only as configured for `DELETED`).

For each candidate `MusicFile` (isolated per-record transaction):
1. Compute `newAudioKey = storageKeyBuilder.rewriteLegacyKey(user, m.storageKey)` and `newArtworkKey = m.artworkStorageKey?.let { storageKeyBuilder.rewriteLegacyKey(user, it) }`.
2. If `dryRun=true`, record planned mapping and continue.
3. Verify source object exists (`headObject` / `exists`). If missing in R2, record error and skip without modifying DB.
4. Server-side copy in R2: `copyObject(oldAudioKey, newAudioKey)` (and artwork if needed).
5. Update DB in transaction: `m.storageKey = newAudioKey`, `m.artworkStorageKey = newArtworkKey` (skip if key already migrated).
6. **Only after DB transaction commits:** evict `oldAudioKey` / `oldArtworkKey` from presigned URL cache and call `storageService.delete(oldKey)`.
   - If DB commit fails -> `newKey` can be cleaned up and `oldKey` remains untouched.
   - If `delete(oldKey)` fails after DB commit -> DB already points to valid `newKey`; log warning for cleanup.

### 4.3 Safety & Edge Cases
- **In-flight direct uploads during rollout:** Re-run migration once after ~15 minutes (presigned PUT URL TTL) to catch any upload initiated right before Phase A deployment.
- **No external references to `storage_key`:** Verified across codebase (`user_playback_state` and `playlist_item` reference `music_file.id`, not `storage_key`).
- **Waveform cache in `AudioEditorService`:** Keyed by `waveform:${musicFile.storageKey}:$samples`; after migration, next editor open recomputes/caches under the new key automatically and old entries expire via Caffeine TTL.
