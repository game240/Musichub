# Full Redis Removal & Caffeine Write-Behind Playback Timeline Plan

- **Date:** 2026-12-03
- **Status:** Implemented (Automated Backend & Frontend Checks Passed; Live Docker Smoke Test Pending)
- **Target Branch:** `feat/remove-redis-caffeine-playback` (cut from `dev`)
- **Assumption:** Single backend container deployment ([docker-compose.prod.yml](file:///c:/vscode/Musichub/docker-compose.prod.yml)) where in-memory JVM caches (`Caffeine`) do not need cross-instance synchronization.

---

## 1. Overview & Architecture Decisions

1. **Complete Redis Removal**:
   - Remove Redis from Docker Compose (`docker-compose.yml`, `docker-compose.prod.yml`), Gradle (`spring-boot-starter-data-redis`), Spring Boot configuration (`application.yml`), and `RedisConfig.kt`.
   - Migrate all 7 Redis usages in the backend (`PlaybackService`, `AuthService`, `TokenBlacklistService`, `RateLimiterService`, `RecentlyPlayedService`, `CloudflareR2StorageService`, `AudioEditorService`) to Caffeine in-memory caches and/or PostgreSQL.
2. **Option 3 for Playback Timeline (`PlaybackService`)**:
   - Use a **Caffeine read/session cache + lock-free dirty snapshot map (`ConcurrentHashMap`)** for fast in-memory timeline updates without Redis network hops.
   - **Structural changes** (track change, queue/shuffle/repeat/index change) write immediately to PostgreSQL (`user_playback_state`) and clear the user's dirty flag.
   - **Position-only updates (`currentPositionMs`)** update memory only (0 DB writes on request thread) and are flushed in batches via `@Scheduled` (every 10 seconds) using a lightweight single-row partial `UPDATE` query, plus `@PreDestroy` flush on graceful shutdown.
3. **Frontend Timeline Sync Enhancement (Option A)**:
   - Update `playerStore.ts` to sync `currentPositionMs` **every 10 seconds** during active playback, **on `seekTo`**, **immediately on `pause`** (both explicit `pause()` and OS/hardware `<audio>` `pause` events), and **on tab background/close (`visibilitychange` / `pagehide`)** via `fetch(..., { method: 'PUT', keepalive: true })`.

---

## 2. Step-by-Step Milestones

### Milestone 1: Dependency & Infrastructure Preparation (Add Caffeine)
- [ ] Cut feature branch `feat/remove-redis-caffeine-playback` from `dev`.
- [ ] Update `backend/build.gradle.kts`:
  - Add `implementation("com.github.ben-manes.caffeine:caffeine")` (version managed by Spring Boot 3.3.0 BOM).
  - Keep `spring-boot-starter-data-redis` temporarily until Milestone 2–3 migrations compile, or remove together in Milestone 4 to keep each milestone compilable if preferred.

### Milestone 2: Playback Timeline Write-Behind (`PlaybackService` & `PlaybackStateRepository`)
- [ ] Update `backend/src/main/kotlin/com/musichub/backend/domain/playback/PlaybackStateRepository.kt`:
  - Add partial position update query so periodic flushes do not rewrite `BIGINT[]` queue columns:
    ```kotlin
    @Modifying
    @Query("UPDATE PlaybackState p SET p.currentPositionMs = :positionMs, p.updatedAt = :updatedAt WHERE p.userId = :userId")
    fun updatePosition(userId: Long, positionMs: Long, updatedAt: Instant): Int
    ```
- [ ] Refactor `backend/src/main/kotlin/com/musichub/backend/domain/playback/PlaybackService.kt`:
  - Remove `StringRedisTemplate` and `ObjectMapper` dependencies.
  - Add Caffeine `sessionCache: Cache<Long, PlaybackSessionData>` (`maximumSize(10_000)`, `expireAfterAccess(Duration.ofDays(1))`) for warm reads.
  - Add `dirtySessions: ConcurrentHashMap<Long, PlaybackSessionData>` separately from `sessionCache` so Caffeine eviction can never drop un-flushed timeline positions.
  - Update `getPlaybackState(userId)`:
    - Read `dirtySessions[userId] ?: sessionCache.getIfPresent(userId)` first.
    - On miss, query `playbackStateRepository.findById(userId)`, populate `sessionCache`, and return DTOs.
  - Update `updatePlaybackState(userId, request)`:
    - Resolve previous session from `dirtySessions[userId] ?: sessionCache.getIfPresent(userId)` (if `null`, check DB once or treat `structuralChanged = true`).
    - Guard against out-of-order stale payloads using timestamp/sequence if needed, then store `sessionData` in `sessionCache`.
    - If `structuralChanged`: call `saveToDatabase(userId, sessionData)` synchronously; on success, remove from `dirtySessions` (using `dirtySessions.remove(userId, sessionData)` or only removing matching/older snapshot). If DB save fails, keep in `dirtySessions` so the next flush retries rather than leaving DB permanently stale.
    - If only `currentPositionMs` changed: put `sessionData` into `dirtySessions[userId]` (0 DB write on request thread).
  - Add `@Scheduled(fixedDelay = 10_000)` `flushDirtyPositions()`:
    - Iterate `dirtySessions.entries`, atomically claim each snapshot with `dirtySessions.remove(userId, snapshot)`.
    - Execute `playbackStateRepository.updatePosition(userId, snapshot.currentPositionMs, Instant.ofEpochMilli(snapshot.updatedAt))` inside a transaction (`TransactionOperations` or helper transactional bean).
    - If `updatePosition` returns `0` (row does not exist yet), fall back to `saveToDatabase(userId, snapshot)`.
    - If an exception occurs for a `userId`, re-insert `dirtySessions.putIfAbsent(userId, snapshot)` so newer updates aren't overwritten and failed updates are retried next cycle.
  - Add `@PreDestroy` `flushOnShutdown()`:
    - Invoke `flushDirtyPositions()` before application context shutdown to persist pending positions during `docker compose down` / rolling updates.
- [ ] Update `backend/src/test/kotlin/com/musichub/backend/domain/playback/PlaybackServiceTest.kt`:
  - Remove `StringRedisTemplate` / `ValueOperations` mocks.
  - Cover: warm memory hit skipping DB, cold miss falling back to DB and warming `sessionCache`, structural change persisting immediately and clearing dirty buffer, position-only change writing memory only (`0` DB writes), `flushDirtyPositions()` calling `updatePosition` (and fallback insert when `0` rows updated), failed flush re-queuing without clobbering newer updates, and `flushOnShutdown()`.

### Milestone 3: Migrate Remaining 6 Redis Consumers to Caffeine / PostgreSQL
- [ ] **Refresh Token (`backend/src/main/kotlin/com/musichub/backend/domain/auth/AuthService.kt`)**:
  - Remove `StringRedisTemplate` fast-path (`auth:refresh:*`) in `refresh()`, `logout()`, and `issueTokens()`.
  - Use PostgreSQL `refreshTokenRepository` directly (already implements full rotation + stolen-token `revokeAllByUserId` logic in lines 234–246).
  - Check whether `RefreshTokenData.kt` is still referenced anywhere; delete if unused.
  - Update `AuthServiceTest.kt` to remove Redis mocks and assert PostgreSQL token rotation/logout behavior.
- [ ] **Access Token Blacklist (`backend/src/main/kotlin/com/musichub/backend/global/security/TokenBlacklistService.kt`)**:
  - Replace `StringRedisTemplate` with Caffeine `Cache<String, Instant>` (`maximumSize(100_000)`, `expireAfterWrite(15, TimeUnit.MINUTES)` or custom `Expiry` matching remaining token TTL, storing `expiresAt` and checking `Instant.now().isBefore(expiresAt)`).
  - Update `TokenBlacklistServiceTest.kt` to test real Caffeine expiration/lookup behavior without Redis mocks.
- [ ] **Rate Limiter (`backend/src/main/kotlin/com/musichub/backend/global/ratelimit/RateLimiterService.kt`)**:
  - Replace `StringRedisTemplate` with Caffeine `Cache<String, RateLimitWindow>` (`maximumSize(50_000)`, `expireAfterAccess(1, TimeUnit.HOURS)`), using `cache.asMap().compute(key, ...)` to atomically increment or reset expired fixed windows per `window: Duration`.
  - Update `RateLimiterServiceTest.kt` to verify quota enforcement, window reset after duration elapses, and `reset(key)`.
- [ ] **Presigned URL Cache (`backend/src/main/kotlin/com/musichub/backend/domain/storage/CloudflareR2StorageService.kt`)**:
  - Replace `StringRedisTemplate` with Caffeine `Cache<String, CachedUrl>` (custom `Expiry` using the same TTL rule: `duration >= 1h -> 50m`, `> 10m -> duration - 5m`, else `duration`, `maximumSize(10_000)`).
  - Update `delete(key)` to call `presignedCache.invalidate(key)`.
  - Update `CloudflareR2StorageServiceTest.kt` to verify cache hit, cache miss, and eviction on `delete()`.
- [ ] **Recently Played Tracks (`backend/src/main/kotlin/com/musichub/backend/domain/music/RecentlyPlayedService.kt`)**:
  - Replace Redis ZSET (`user:recent:tracks:{userId}`) with Caffeine `Cache<Long, MutableMap<Long, Long>>` (`maximumSize(5_000)`, `expireAfterAccess(6, TimeUnit.HOURS)`), maintaining up to `30` entries per user sorted by timestamp descending (synchronized per user map or immutable replacement).
  - Preserve existing PostgreSQL `MusicFile.incrementPlayCount()` and `findTop30ByUserIdAndStatusAndLastPlayedAtIsNotNullOrderByLastPlayedAtDesc` fallback + warm-up.
  - Update `RecentlyPlayedServiceTest.kt`.
- [ ] **Waveform Cache (`backend/src/main/kotlin/com/musichub/backend/domain/editor/AudioEditorService.kt`)**:
  - Replace `StringRedisTemplate` (`waveform:{storageKey}:{samples}`) with Caffeine `Cache<String, CachedWaveformPayload>` (`expireAfterWrite(WAVEFORM_CACHE_TTL)`, `maximumSize(1_000)`).
  - Update `AudioEditorServiceTest.kt`.

### Milestone 4: Strip Out Redis Config, Dependencies & Containers
- [ ] Delete `backend/src/main/kotlin/com/musichub/backend/global/config/RedisConfig.kt` and `backend/src/test/kotlin/com/musichub/backend/global/config/RedisConfigTest.kt`.
- [ ] Remove `implementation("org.springframework.boot:spring-boot-starter-data-redis")` from `backend/build.gradle.kts`.
- [ ] Remove `spring.data.redis` block from `backend/src/main/resources/application.yml`.
- [ ] Remove `redis` service, `redis_data` volume, `SPRING_DATA_REDIS_*` env vars, and `depends_on.redis` from `docker-compose.yml` and `docker-compose.prod.yml`.
- [ ] Grep repository for any remaining `Redis` imports, properties, or env references (`git grep -i redis`) to ensure zero leftover references.

### Milestone 5: Frontend Playback Timeline Sync (10s Interval + Pause + Seek + Pagehide)
- [ ] Update `frontend/src/api/playbackApi.ts`:
  - Add `flushPlaybackStateKeepalive(data: UpdatePlaybackStateRequest): void` using `fetch('/api/users/me/playback', { method: 'PUT', keepalive: true, credentials: 'include', headers: { 'Content-Type': 'application/json', ...(getAccessToken() ? { Authorization: 'Bearer ' + getAccessToken() } : {}) }, body: JSON.stringify(data) })` (ignoring errors silently so page unload never blocks or throws).
- [ ] Update `frontend/src/stores/playerStore.ts`:
  - Extract `buildPlaybackPayload(state)` helper so all sync paths build identical payloads.
  - Track `lastPlaybackSyncAt = 0` and `hasPendingPlaybackSync = false`.
  - Add `flushPlaybackSyncNow({ keepalive?: boolean } = {})`:
    - Clears any pending `playbackDebounceTimer`.
    - Updates `lastPlaybackSyncAt = Date.now()` and `hasPendingPlaybackSync = false`.
    - If `!userApi.isLoggedIn()`, returns early.
    - If `keepalive`, calls `playbackApi.flushPlaybackStateKeepalive(payload)`; otherwise calls `playbackApi.updatePlaybackState(payload)`.
  - Update `schedulePlaybackSync()`:
    - Sets `hasPendingPlaybackSync = true`, schedules 2.5s debounced `flushPlaybackSyncNow()`.
  - **Pause reliability**:
    - Update `pause()` to call `flushPlaybackSyncNow()` immediately instead of waiting 2.5s.
    - In `audioElement.addEventListener('pause', ...)`: if `!audioElement.ended && get().currentTrack`, trigger `flushPlaybackSyncNow()` (deduplicated via short guard or shared `lastPlaybackSyncAt` check if `pause()` already fired it synchronously) so OS media controls / Bluetooth headset / lockscreen pauses also persist immediately.
  - **10-second active playback sync**:
    - In `audioElement.addEventListener('timeupdate', ...)`: when `!audioElement.paused && audioElement.readyState >= 3 && userApi.isLoggedIn() && get().currentTrack`, if `Date.now() - lastPlaybackSyncAt >= 10_000`, call `flushPlaybackSyncNow()`.
  - **Seek sync**:
    - In `seekTo(timeInSeconds)`: call `schedulePlaybackSync()` so manual scrub/seek positions are saved even without pausing.
  - **Tab background / unload sync**:
    - Register `visibilitychange` (when `document.visibilityState === 'hidden'`) and `pagehide` listeners in browser environment: if `userApi.isLoggedIn()` and `(get().isPlaying || hasPendingPlaybackSync)` and `get().currentTrack`, call `flushPlaybackSyncNow({ keepalive: true })`.
  - **Logout cleanup**:
    - Ensure `clearQueue()` / auth logout cancels any pending `playbackDebounceTimer` so stale state isn't sent after logout.

### Milestone 6: Verification
- [x] Run backend test suite:
  - `./gradlew test` (inside `backend/`) and confirm all tests pass.
- [ ] Run backend boot/build check without Redis running:
  - `./gradlew bootJar` (inside `backend/`), verify `spring-boot-starter-data-redis` is absent from dependencies (`./gradlew dependencies --configuration runtimeClasspath | Select-String -Pattern "redis|lettuce|caffeine"`).
- [x] Run frontend checks:
  - `npm --prefix frontend run build`
  - `npm --prefix frontend run lint`
  - `npm --prefix frontend run format:check`
- [ ] Live smoke test (`docker compose up` with Postgres + Backend + Frontend only, no Redis container):
  - Verify login / refresh / logout (token blacklist) / rate limit / R2 presigned URL / recently played / waveform cache.
  - Verify playback timeline persistence across:
    1. Playing a track > 10s without pausing and refreshing the page (`GET /api/users/me/playback` restores ~10s boundary or `pagehide` exact position).
    2. Dragging seek bar while paused and refreshing.
    3. Pausing via UI button and via OS/browser media pause control, then immediately refreshing.
    4. Graceful backend container stop (`docker compose stop backend`) flushes dirty playback positions to `user_playback_state`.
