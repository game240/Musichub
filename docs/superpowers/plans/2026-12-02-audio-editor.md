# Audio Editor Implementation Plan

- **Date:** 2026-12-02
- **Spec:** [docs/superpowers/specs/2026-12-02-audio-editor-design.md](file:///c:/vscode/Musichub/docs/superpowers/specs/2026-12-02-audio-editor-design.md)
- **Status:** Implemented (Backend & Frontend Verified; StyleSeed / Live E2E Pending)
- **Branch:** `feat/audio-editor` (cut from `dev`)

---

## 1. Execution Rules

- `AGENTS.md`: Design approved before implementation; plan written before touching code.
- Frontend component hierarchy: keep `atoms/`, `molecules/`, `organisms/`, `templates/` domain-agnostic (only add `'2xl'` / `'3xl'` size options to `organisms/Modal.tsx`); place all audio editor components under `frontend/src/components/pages/library/editor/`.
- Visual quality: build and review frontend editor UI with StyleSeed (`ss-build`, `ss-review`, `ss-score`, `ss-verify`).
- Verification: run backend `./gradlew test` and frontend `build`, `lint`, `format:check` before reporting completion.

---

## 2. Step-by-Step Milestones

### Milestone 1: Backend FFmpeg Analysis & Editing Engine
- [x] Create `backend/src/main/kotlin/com/musichub/backend/domain/editor/AudioEditorEngine.kt`:
  - `probeDurationMs(inputFile: File): Long` using `ffprobe`.
  - `extractWaveformPeaks(inputFile: File, sampleCount: Int): WaveformAnalysisResult` streaming `ffmpeg -ac 1 -ar 8000 -f s16le pipe:1` into bucketed normalized peaks (`0.0..1.0`).
  - `renderEditedAudio(inputFile: File, outputFile: File, extension: String, options: AudioEditRenderOptions): RenderedAudioResult` building the FFmpeg filtergraph (`atrim` + `asetpts`, optional `loudnorm`, optional `volume`, conditional `alimiter`, optional `afade` in/out), format-appropriate codec flags, metadata/artwork mapping, process timeouts, and `ffprobe` duration measurement on output.
- [x] Write unit tests in `backend/src/test/kotlin/com/musichub/backend/domain/editor/AudioEditorEngineTest.kt` covering filtergraph generation, codec flag selection per format, peak normalization math, and validation helpers.

### Milestone 2: Backend Audio Editor Service, Controller & Tests
- [x] Create `backend/src/main/kotlin/com/musichub/backend/domain/editor/AudioEditorService.kt`:
  - `getWaveform(userId, musicFileId, samples)`: ownership & `ACTIVE` check, Redis cache lookup/store (`waveform:{storageKey}:{samples}`, 24h TTL), R2 temp download + `AudioEditorEngine.extractWaveformPeaks`, presigned `previewUrl` generation (without incrementing `playCount`).
  - `editAudio(userId, musicFileId, request)`:
    - Request parameter validation, no-op check, `tagSyncStatus == SYNCING` (`409 Conflict`) guard, per-user concurrency lock (`409 Conflict`), global `Semaphore(2)`, and `RateLimiterService` rate limit.
    - Temp file lifecycle (download from R2 → FFmpeg render → upload to new UUID key → DB update → cleanup in `finally`).
    - `OVERWRITE` atomic key swap: quota delta check, new key upload, DB + user storage delta update, old R2 key delete + presigned cache eviction.
    - `COPY` save: full quota check, new key upload, artwork key duplication (if present), new `MusicFile` creation with default or custom `copyTitle`, user storage increment.
- [x] Create `backend/src/main/kotlin/com/musichub/backend/domain/editor/AudioEditorController.kt`:
  - `GET /api/music-files/{id}/waveform`
  - `POST /api/music-files/{id}/edit`
  - Ensure `GlobalExceptionHandler` maps conflict (`IllegalStateException` / custom `AudioEditConflictException`) to `409 Conflict` cleanly.
- [x] Write `AudioEditorServiceTest.kt` and `AudioEditorControllerTest.kt` under `backend/src/test/kotlin/com/musichub/backend/domain/editor/`.
- [x] Run `./gradlew test` inside `backend/` and verify all tests pass.

### Milestone 3: Frontend API, Player Cache Sync & Modal Size Support
- [x] Create `frontend/src/types/audioEditor.ts` (`WaveformResponse`, `AudioEditRequest`, `AudioEditSaveMode`, `AudioEditResponse`).
- [x] Create `frontend/src/api/audioEditorApi.ts` (`getWaveform`, `editAudio`).
- [x] Update `frontend/src/components/organisms/Modal.tsx` to support `maxWidth?: 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '3xl'`.
- [x] Update `frontend/src/stores/playerStore.ts` to add `invalidateTrackAudio(updatedTrack: MusicFileDto)`:
  - Evict `streamUrlCache` entry for `updatedTrack.id`.
  - Update track metadata & `durationMs` in `queue`, `shuffledQueue`, and `currentTrack`.
  - Reset active `<audio>` source/time if `updatedTrack.id === currentTrack?.id`.

### Milestone 4: Frontend Audio Editor UI & Library Integration
- [x] Create `frontend/src/components/pages/library/editor/timeFormat.ts` (`formatMsToPreciseTime`, `parseTimeToMs`, `dbToPercent`).
- [x] Create `frontend/src/components/pages/library/editor/useAudioPreview.ts`:
  - Range playback `[startMs, endMs]`, loop toggle, real-time Web Audio `GainNode` + fade envelope preview, automatic CORS fallback to standard `<audio>`, clean teardown.
- [x] Create `frontend/src/components/pages/library/editor/WaveformTrimmer.tsx`:
  - HiDPI Canvas waveform, dimmed cut zones, draggable start/end handles (mouse + touch), playhead scrub, numeric `mm:ss.s` inputs, selection duration readout, reset button.
- [x] Create `frontend/src/components/pages/library/editor/VolumeControls.tsx`:
  - Gain slider (`-20 dB` to `+12 dB` with `%`), reset `0 dB`, `Normalize` toggle, `Fade In` & `Fade Out` sliders (`0~5s`).
- [x] Create `frontend/src/components/pages/library/editor/AudioEditorModal.tsx`:
  - Combines `WaveformTrimmer`, `VolumeControls`, preview transport bar, summary bar (original vs edited duration), save mode toggle (`원본 덮어쓰기` / `새 음원으로 저장`), copy title input, loading overlay during FFmpeg processing, and error/success toast handling.
- [x] Wire entry points in `TrackRow.tsx` (`Scissors` icon + mobile dropdown item), `TrackTable.tsx`, and `LibraryPage.tsx` (pause global player on open, invalidate queries + `playerStore.invalidateTrackAudio` + `updateStorageUsage` on save).

### Milestone 5: Verification & Visual Review
- [x] Run backend tests: `./gradlew test` (inside `backend/`).
- [x] Run frontend checks:
  - `npm --prefix frontend run build`
  - `npm --prefix frontend run lint`
  - `npm --prefix frontend run format:check`
- [ ] Perform StyleSeed visual review (`ss-review` / `ss-score` / `ss-verify`) on `AudioEditorModal` (desktop & mobile viewports).
- [ ] Verify end-to-end with real audio files (Trim + Gain + Normalize + Fade, both `OVERWRITE` and `COPY` modes, playback cache refresh, and download integrity).
