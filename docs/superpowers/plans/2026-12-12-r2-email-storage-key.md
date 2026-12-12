# R2 Email-Based Storage Key Implementation Plan

- **Date:** 2026-12-12
- **Prerequisite:** `V10__add_unique_users_email.sql` applied & `2026-12-12-email-unique-auth-fixes.md` policy resolved
- **Status:** Planned (Awaiting User Approval Before Code Changes)

---

## 1. Goal & Key Design Decisions

Replace numeric `users/{userId}/...` R2 object keys with email-based keys (`users/{email}/...`) so objects are directly identifiable by user email in the Cloudflare R2 Dashboard.

### Decision Point: Direct `user.email` vs. Immutable `storage_prefix` Column
1. **Option A — Use normalized/sanitized `user.email` directly:**
   - Key format: `users/{sanitizedEmail}/audio/{uuid}.{ext}` and `users/{sanitizedEmail}/artwork/{uuid}.{ext}`.
   - Pros: No extra DB column needed; R2 dashboard immediately shows `users/hong@gmail.com/`.
   - Trade-off: If a Google user ever changes their Google primary email, future uploads go to the new email folder while old files stay under the old email key (playback/download/delete still work via `music_file.storage_key`).
2. **Option B (Recommended for strict folder stability) — Add immutable `users.storage_prefix`:**
   - Populate `storage_prefix` once at `User` creation using sanitized `email` (and backfill existing users).
   - Pros: All files for a user remain in one R2 folder even if their Google email changes later.

### Email Sanitization Rules
- Normalize with `trim().lowercase()`.
- Preserve S3/R2-friendly characters (`a-z`, `0-9`, `@`, `.`, `_`, `-`, `+`).
- Replace unsafe path/URL characters (`/`, `\`, whitespace, control chars, `..`) with `_`.
- Ensure resulting `storage_key` stays well within `music_file.storage_key` (`VARCHAR(500)`).

---

## 2. Implementation Milestones

### Milestone 1: Centralize R2 Key Generation (`StorageKeyBuilder`)
- [ ] Create `backend/src/main/kotlin/com/musichub/backend/domain/storage/StorageKeyBuilder.kt`:
  - `userFolder(user: User): String` (sanitized email or `user.storagePrefix`)
  - `audioKey(user: User, extension: String): String` -> `"users/${userFolder(user)}/audio/${UUID.randomUUID()}.$safeExt"`
  - `artworkKey(user: User, extension: String): String` -> `"users/${userFolder(user)}/artwork/${UUID.randomUUID()}.$safeExt"`
  - `isOwnedKey(user: User, storageKey: String): Boolean` (validates key prefix during `completeDirectUpload`; also allow legacy `users/${user.id}/` if transitional compatibility is needed).

### Milestone 2: Replace All 8 Hardcoded Key Sites
- [ ] `MusicFileService.kt`:
  - `initiateDirectUpload` (L83) -> `storageKeyBuilder.audioKey(user, extension)` (fetch `User` or pass `email`/prefix)
  - `completeDirectUpload` (L93, L113) -> validate `storageKey` ownership prefix & use `storageKeyBuilder.artworkKey(user, artExt)`
  - `uploadViaProxy` (L159, L180) -> `storageKeyBuilder.audioKey` & `storageKeyBuilder.artworkKey`
- [ ] `ExtractionService.kt`:
  - Audio upload key (L288) -> `storageKeyBuilder.audioKey(job.user, "mp3")`
  - Artwork upload key (L302) -> `storageKeyBuilder.artworkKey(job.user, "jpg")`
- [ ] `AudioEditorService.kt`:
  - Rendered audio upload key (L422) -> `storageKeyBuilder.audioKey(user, context.extension)`
  - Cloned artwork key (L634) -> `storageKeyBuilder.artworkKey(user, artExt)`

### Milestone 3: Existing R2 Objects (`users/1/...`, `users/2/...`) Handling
- [ ] **Zero-downtime default:** Existing files already have full `storage_key` / `artwork_storage_key` saved in `music_file`, so playback, download, edit, and deletion continue to work with no mandatory R2 copy.
- [ ] **Optional one-off R2 migration (Admin CLI / Service job):**
  - If existing `users/{id}/...` objects should also be moved to `users/{email}/...`:
    1. Query `music_file` joined with `users` where `storage_key LIKE 'users/' || user_id || '/%'` (or `artwork_storage_key`).
    2. Copy object in R2 via `S3Client.copyObject` to the new email-based key.
    3. Update `music_file.storage_key` / `artwork_storage_key` in PostgreSQL and evict `CloudflareR2StorageService` `presignedCache`.
    4. Delete the old R2 object only after DB commit succeeds (support `--dry-run` first).

### Milestone 4: Tests & Verification
- [ ] Add `StorageKeyBuilderTest.kt` (email sanitization, special characters, path traversal prevention, length check).
- [ ] Update/add assertions in `MusicFileServiceUpdateTest.kt`, `ExtractionServiceTest.kt`, `AudioEditorServiceTest.kt` verifying email-based keys.
- [ ] Run `./gradlew test` in `backend/`.
