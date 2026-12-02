# Design: Audio Editor (Trim, Volume, Normalize, Fade)

- **Date:** 2026-12-02
- **Status:** Approved
- **Target Components:**
  - Backend:
    - `backend/src/main/kotlin/com/musichub/backend/domain/editor/AudioEditorEngine.kt`
    - `backend/src/main/kotlin/com/musichub/backend/domain/editor/AudioEditorService.kt`
    - `backend/src/main/kotlin/com/musichub/backend/domain/editor/AudioEditorController.kt`
    - `backend/src/test/kotlin/com/musichub/backend/domain/editor/*`
  - Frontend:
    - `frontend/src/types/audioEditor.ts`
    - `frontend/src/api/audioEditorApi.ts`
    - `frontend/src/components/organisms/Modal.tsx`
    - `frontend/src/components/pages/library/editor/AudioEditorModal.tsx`
    - `frontend/src/components/pages/library/editor/WaveformTrimmer.tsx`
    - `frontend/src/components/pages/library/editor/VolumeControls.tsx`
    - `frontend/src/components/pages/library/editor/useAudioPreview.ts`
    - `frontend/src/components/pages/library/editor/timeFormat.ts`
    - `frontend/src/components/pages/library/track/TrackRow.tsx`
    - `frontend/src/components/pages/library/track/TrackTable.tsx`
    - `frontend/src/components/pages/library/LibraryPage.tsx`
    - `frontend/src/stores/playerStore.ts`

---

## 1. Overview & Architecture Decisions

### 1.1 Confirmed User Requirements
1. **Cut/Trim Scope:** Head/tail **Trim** — select `[startMs, endMs]` to keep the desired section.
2. **Save Mode:** Support both **Overwrite original (`OVERWRITE`)** and **Save as new track (`COPY`)**, selectable in the editor modal before saving.
3. **Volume & Polish Controls:**
   - Manual gain slider (`-20 dB` to `+12 dB`, displayed alongside `%` equivalent)
   - One-click loudness normalization (`normalize`, EBU R128 `loudnorm`)
   - Fade In / Fade Out (`0` to `5000 ms`)
4. **UI Form:** Wide modal (`AudioEditorModal`, `max-w-2xl` / `max-w-3xl`) launched directly from the Library track row (desktop action icon + mobile dropdown menu) to preserve browsing context.

### 1.2 Processing Architecture (Backend FFmpeg)
- `ffmpeg` is already bundled in `backend/Dockerfile` (`apk add --no-cache ffmpeg ...`).
- Processing runs on the backend rather than in-browser (`ffmpeg.wasm`) to:
  - Avoid ~30 MB WASM payloads and `COOP`/`COEP` header conflicts with Google OAuth popups.
  - Consistently handle all supported upload formats (`mp3`, `flac`, `m4a`, `wav`, `aac`, `ogg`).
  - Preserve embedded metadata and album artwork cleanly and reliably on mobile devices.
- No database schema migration is required; `music_file` already stores `storage_key`, `file_name`, `mime_type`, `file_size`, `duration_ms`, `artwork_storage_key`, `tag_sync_status`, and `updated_at`.

### 1.3 Waveform & Live Preview Strategy
- **Waveform Peaks API:** Backend extracts a lightweight normalized peak array (default `240` buckets, ~2 KB JSON) using `ffmpeg` mono PCM output piped directly into JVM memory, and caches the result in Redis keyed by `waveform:{storageKey}:{samples}` (TTL 24h).
- **Preview Audio URL:** `GET /api/music-files/{id}/waveform` also returns a presigned `previewUrl` **without** calling `incrementPlayCount()` so opening the editor never skews playback statistics.
- **Web Audio Gain Preview:** The frontend preview hook attaches `AudioContext` + `GainNode` to an `<audio crossOrigin="anonymous">` element so users can hear both attenuation (`< 0 dB`) and amplification (`> 0 dB`) plus live fade-in/fade-out envelopes over `[startMs, endMs]`. If cross-origin media access is blocked by R2 CORS in any environment, it automatically falls back to standard `<audio>` playback (attenuation 0–100% still works; a subtle notice indicates `+dB` boost will be applied on save).

---

## 2. Backend Design (`domain/editor/`)

### 2.1 Endpoints

| Method | Path | Purpose | Response |
|---|---|---|---|
| `GET` | `/api/music-files/{id}/waveform?samples=240` | Compute/return cached waveform peaks, exact `durationMs`, and `previewUrl` | `200 OK` `WaveformResponse` |
| `POST` | `/api/music-files/{id}/edit` | Render edited audio synchronously with FFmpeg on backend disk, then enqueue background R2 upload (`OVERWRITE` or `COPY`) | `202 Accepted` `AudioEditJobResponse` |
| `GET` | `/api/music-files/edit-jobs/{jobId}` | Poll R2 upload/persistence progress (`UPLOADING`, `COMPLETED`, `FAILED`) | `200 OK` `AudioEditJobResponse` |

All endpoints require JWT authentication (`anyRequest().authenticated()`) and verify track ownership (`findByIdAndUserId`) and `MusicFileStatus.ACTIVE`.

### 2.2 DTOs

```kotlin
enum class AudioEditSaveMode {
    OVERWRITE,
    COPY
}

enum class AudioEditJobStatus {
    UPLOADING,
    COMPLETED,
    FAILED
}

data class WaveformResponse(
    val musicFileId: Long,
    val durationMs: Long,
    val sampleCount: Int,
    val peaks: List<Float>,
    val previewUrl: String
)

data class AudioEditRequest(
    val startMs: Long,
    val endMs: Long,
    val gainDb: Double = 0.0,
    val normalize: Boolean = false,
    val fadeInMs: Long = 0,
    val fadeOutMs: Long = 0,
    val saveMode: AudioEditSaveMode = AudioEditSaveMode.COPY,
    val copyTitle: String? = null
)

data class AudioEditJobResponse(
    val jobId: String,
    val musicFileId: Long,
    val saveMode: AudioEditSaveMode,
    val status: AudioEditJobStatus,
    val renderedDurationMs: Long? = null,
    val renderedFileSize: Long? = null,
    val musicFile: MusicFileDto? = null,
    val storageDeltaBytes: Long? = null,
    val errorMessage: String? = null
)
```

### 2.3 Validation, Concurrency & Rate Limits
- `samples` query param clamped to `[60, 480]` (default `240`).
- `startMs >= 0`, `endMs > startMs`, `endMs - startMs >= 500` (minimum 0.5s output), `endMs <= sourceDurationMs + 500` (small tolerance for header rounding; clamped to actual duration).
- `gainDb` in `[-20.0, 12.0]`.
- `fadeInMs` in `[0, 5000]`, `fadeOutMs` in `[0, 5000]`, and `fadeInMs + fadeOutMs <= (endMs - startMs)`.
- **No-op guard:** If `saveMode == OVERWRITE` and trim covers the entire track (`startMs == 0` and `endMs >= durationMs - 50`) and `gainDb == 0.0` and `!normalize` and `fadeInMs == 0` and `fadeOutMs == 0`, return `400 Bad Request`.
- **Tag Sync Conflict:** If `musicFile.tagSyncStatus == TagSyncStatus.SYNCING`, return `409 Conflict` to prevent concurrent R2 write races with background tag rewriting.
- **Per-User Concurrency Lock:** `ConcurrentHashMap.newKeySet<Long>()` prevents the same user from running multiple FFmpeg edits simultaneously (`409 Conflict`).
- **Global FFmpeg Semaphore:** `Semaphore(2)` caps concurrent FFmpeg render processes to protect server CPU/RAM.
- **Rate Limit:** Reuse `RateLimiterService` (e.g., `ratelimit:audio-edit:{userId}`, 15 requests per 10 minutes).
- **Process Timeout:** 90 seconds for edit rendering, 30 seconds for waveform analysis; forcibly destroy process on timeout and always delete temp directory in `finally`.

### 2.4 FFmpeg Processing Details (`AudioEditorEngine`)
- **Duration Probe (`ffprobe`):**
  - `ffprobe -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 <input>`
  - Returns exact duration in milliseconds.
- **Waveform Extraction:**
  - `ffmpeg -v error -i <input> -ac 1 -ar 8000 -f s16le pipe:1`
  - Read 16-bit little-endian signed samples from stdout, partition into `samples` buckets, compute peak amplitude per bucket, normalize to `0.0..1.0` (rounded to 3 decimal places).
- **Edit Filtergraph (`-af`):**
  1. Sample-accurate trim: `atrim=start=${startSec}:end=${endSec},asetpts=PTS-STARTPTS`
  2. Optional loudness normalization: `loudnorm=I=-14:TP=-1.5:LRA=11`
  3. Optional manual gain: `volume=${gainDb}dB`
  4. Clipping protection when `normalize || gainDb > 0.0`: `alimiter=limit=0.98:attack=5:release=50`
  5. Optional fade-in: `afade=t=in:st=0:d=${fadeInSec}`
  6. Optional fade-out: `afade=t=out:st=${fadeOutStartSec}:d=${fadeOutSec}`
- **Output Codec & Metadata Preservation:**
  - `mp3`: `-c:a libmp3lame -q:a 2 -id3v2_version 3` + `-map 0:a:0 -map 0:v? -c:v copy -map_metadata 0`
  - `m4a` / `aac`: `-c:a aac -b:a 256k -movflags +faststart` + `-map 0:a:0 -map 0:v? -c:v copy -map_metadata 0`
  - `flac`: `-c:a flac` + `-map 0:a:0 -map 0:v? -c:v copy -map_metadata 0`
  - `wav`: `-c:a pcm_s16le -map 0:a:0 -map_metadata 0`
  - `ogg`: `-c:a libvorbis -q:a 6 -map 0:a:0 -map_metadata 0`

### 2.5 Storage & DB Persistence Semantics
- **`OVERWRITE` (Atomic Key Swap):**
  1. Check storage quota if `newSize > oldSize` (delta only).
  2. Upload rendered file to a **new** UUID key `users/{userId}/audio/{newUuid}.{ext}`.
  3. Update `MusicFile` (`storageKey`, `fileSize`, `durationMs`, `updatedAt`) and adjust `User.storageUsedBytes` by `newSize - oldSize`.
  4. Delete old R2 object (`storageService.delete(oldKey)` — also evicts Redis presigned URL cache). Old waveform cache key naturally expires / is bypassed because `storageKey` changed.
  5. Preserves `music_file.id`, playlist references (`playlist_item`), `playCount`, `lastPlayedAt`, metadata, and `artworkStorageKey`.
- **`COPY` (New Track):**
  1. Validate full storage quota (`systemMaxBytes` and `perUserMaxBytes`) for `newSize` (+ cloned artwork size if present).
  2. Upload rendered file to new UUID key `users/{userId}/audio/{newUuid}.{ext}`.
  3. If original has `artworkStorageKey`, duplicate the artwork object under a new key `users/{userId}/artwork/{artUuid}.{artExt}` so deleting either track never orphans the other's cover art.
  4. Create new `MusicFile` copying metadata (`artist`, `album`, `year`, `genre`, `trackNumber`, `lyrics`), setting `title` to `copyTitle` or `"${baseTitle} (편집본)"` and `fileName` to `"${baseName} (편집본).${ext}"`, and updating `User.storageUsedBytes`.

---

## 3. Frontend Design

### 3.1 Component Structure (per `AGENTS.md`)
- Shared `organisms/Modal.tsx`: extend `maxWidth` union with `'2xl'` (`max-w-2xl`) and `'3xl'` (`max-w-3xl`) — remains 100% domain-agnostic.
- Domain-scoped editor folder `frontend/src/components/pages/library/editor/`:
  - `AudioEditorModal.tsx`: Top-level modal controller, loading/error states, save mode selector (`원본 덮어쓰기` vs `새 음원으로 저장`), copy title input, and submit flow.
  - `WaveformTrimmer.tsx`: HiDPI `<canvas>` waveform display with dimmed excluded regions, indigo (`#5e6ad2` / `#8590ea`) active selection, draggable start/end handles (mouse + touch pointer capture), clickable/draggable playhead, `mm:ss.s` start/end inputs, and trim reset button.
  - `VolumeControls.tsx`: Gain slider (`-20 dB` to `+12 dB`, showing both dB and `%`), `0 dB` reset, `음량 평준화 (Normalize)` toggle, and `페이드 인` / `페이드 아웃` (`0.0s ~ 5.0s`) sliders.
  - `useAudioPreview.ts`: Manages preview `<audio>` + Web Audio `GainNode`, enforces `[startMs, endMs]` boundary playback, applies real-time gain & fade preview, pauses global player when editor opens, and cleans up resources on close.
  - `timeFormat.ts`: Pure utilities for `ms ↔ mm:ss.s` formatting and clamped parsing.

### 3.2 Entry Points & Global State Synchronization
- **Library Entry:** Add `음원 편집` (`Scissors` icon) to `TrackRow.tsx` (both desktop hover actions and mobile `MoreVertical` dropdown menu) and wire through `TrackTable.tsx` → `LibraryPage.tsx`.
- **Player Synchronization (`playerStore.ts`):**
  - When `AudioEditorModal` opens, pause the global player (`usePlayerStore.getState().pause()`).
  - Add `invalidateTrackAudio(updatedTrack: MusicFileDto)` to `playerStore`:
    - Removes `updatedTrack.id` from `streamUrlCache`.
    - Updates `updatedTrack` across `queue`, `shuffledQueue`, and `currentTrack`.
    - If `updatedTrack.id === currentTrack?.id`, stops/resets the `<audio>` element source and `currentTime = 0` so the next play fetches the newly edited audio URL.
- **Query & Quota Refresh:**
  - Invalidate TanStack Query keys `['music-files']`, `['playlists']`, and `['playlist-detail']`.
  - Apply `storageDeltaBytes` to `useAuthStore.getState().updateStorageUsage(delta)`.
  - Display clear toast feedback on success or error.
