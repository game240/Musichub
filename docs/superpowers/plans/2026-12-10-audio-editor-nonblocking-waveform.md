# Audio Editor Non-Blocking Waveform Implementation Plan

- **Date:** 2026-12-10
- **Spec:** [docs/superpowers/specs/2026-12-10-audio-editor-nonblocking-waveform-design.md](file:///host-home/projects/Musichub/docs/superpowers/specs/2026-12-10-audio-editor-nonblocking-waveform-design.md)
- **Status:** Implemented (Backend Tests & Frontend Build/Lint/Changed-File Prettier Verified)

---

## 1. Execution Rules

- `AGENTS.md`: Keep `organisms/audio-editor/` domain-agnostic (`WaveformTrimmer`, `EditorTransportBar`, `VolumeControls`, `useAudioPreview`); keep domain logic in `pages/library/editor/AudioEditorModal.tsx`.
- Follow `docs/frontend-verification-guide.md` (`curly: ['error', 'all']`, Prettier formatting).
- Do not commit, merge, or push without explicit permission.

---

## 2. Milestones

### Milestone 1: Backend Lightweight Preview Endpoint
- [x] Add `AudioPreviewResponse` and `AudioEditorService.getPreviewUrl(userId, musicFileId)` (ownership + `ACTIVE` check, presigned rate limit check, presigned URL generation without incrementing `playCount`).
- [x] Add `@GetMapping("/{id}/preview")` in `AudioEditorController.kt`.
- [x] Add unit tests in `AudioEditorServiceTest.kt` and `AudioEditorControllerTest.kt`.

### Milestone 2: Frontend Non-Blocking Waveform UI & Skeleton
- [x] Add `AudioPreviewResponse` in `frontend/src/types/audioEditor.ts` and `getPreview` in `frontend/src/api/audioEditorApi.ts`.
- [x] Extend `WaveformTrimmer.tsx` with domain-agnostic `waveformStatus` (`'ready' | 'loading' | 'error'`), `waveformErrorMessage`, and `onRetryWaveform` props so only the `h-32` waveform box & zoom toolbar wait on peaks while time inputs stay interactive when `durationMs > 0`.
- [x] Update `EditorTransportBar.tsx` (add `playbackDisabled` so reset/duration remain usable independently while transport play disables gracefully while `previewUrl` is pending).
- [x] Update `AudioEditorModal.tsx` to query `getPreview` and `getWaveform` independently, render all editor sections immediately, enable `Space` preview as soon as `previewUrl` is ready, and gate `전체 초기화` / Save on `durationMs > 0` rather than `waveform`.

### Milestone 3: Verification
- [x] Run backend tests: `./gradlew test` (inside `backend/`).
- [x] Run frontend checks: `pnpm --dir frontend run build`, `pnpm --dir frontend run lint`, and Prettier check on all changed files (passed; `pnpm --dir frontend run format:check` across entire repo reports 3 unrelated pre-existing files).
