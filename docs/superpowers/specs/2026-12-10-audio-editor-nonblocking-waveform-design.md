# Design: Audio Editor Non-Blocking Waveform & Preview Decoupling

- **Date:** 2026-12-10
- **Status:** Approved (Option B)
- **Target Components:**
  - Backend:
    - `backend/src/main/kotlin/com/musichub/backend/domain/editor/AudioEditorService.kt`
    - `backend/src/main/kotlin/com/musichub/backend/domain/editor/AudioEditorController.kt`
    - `backend/src/test/kotlin/com/musichub/backend/domain/editor/AudioEditorServiceTest.kt`
    - `backend/src/test/kotlin/com/musichub/backend/domain/editor/AudioEditorControllerTest.kt`
  - Frontend:
    - `frontend/src/types/audioEditor.ts`
    - `frontend/src/api/audioEditorApi.ts`
    - `frontend/src/components/organisms/audio-editor/WaveformTrimmer.tsx`
    - `frontend/src/components/pages/library/editor/AudioEditorModal.tsx`

---

## 1. Problem Statement

Currently, `AudioEditorModal` blocks the entire editor body (waveform trimmer, time inputs, transport bar, volume/fade controls, save mode options, reset button, and save button) behind `isWaveformLoading` / `isWaveformError` until `GET /api/music-files/{id}/waveform` returns.

Because `getWaveform` downloads the full audio file from R2 and decodes PCM peaks via FFmpeg on cache miss, users wait several seconds before they can inspect or modify controls that do not depend on waveform peaks at all (volume gain, fade-in/out, start/end timestamps via numeric inputs, save mode, copy title, and even saving). Furthermore, `previewUrl` is bundled inside `WaveformResponse`, delaying audio preview even though generating a presigned URL takes milliseconds.

---

## 2. Goals & Non-Goals

### Goals
1. Isolate waveform loading and error UI strictly to the waveform canvas region (`h-32`) inside `WaveformTrimmer`, using a `Skeleton`-based waveform bar placeholder and a localized loading/retry overlay.
2. Keep all non-waveform controls immediately interactive as soon as the modal opens:
   - Track header, numeric trim inputs + 0.1s nudge buttons (when `durationMs > 0`), `VolumeControls`, save mode selector (`COPY` / `OVERWRITE`), `copyTitle` input, `전체 초기화`, and submit button.
3. Decouple `previewUrl` from `getWaveform` via a lightweight `GET /api/music-files/{id}/preview` endpoint (without incrementing `playCount`) so audio preview (`구간 미리듣기`, loop, `Space` shortcut, real-time gain/fade auditioning) works immediately even while waveform analysis runs or if waveform analysis fails.
4. Preserve backward compatibility for `WaveformResponse.previewUrl` and `LandingPage`'s `AudioEditorMockup`.

### Non-Goals
- Changing FFmpeg waveform extraction algorithm or peak resolution.
- Streaming progressive partial waveform chunks.

---

## 3. Architecture & Changes

### 3.1 Backend (`domain/editor/`)

- **DTO (`AudioEditorService.kt`):**
  ```kotlin
  data class AudioPreviewResponse(
      val musicFileId: Long,
      val durationMs: Long?,
      val previewUrl: String
  )
  ```
- **Service (`AudioEditorService.kt`):**
  - Add `getPreviewUrl(userId: Long, musicFileId: Long): AudioPreviewResponse`:
    - Verify ownership (`findByIdAndUserId`) and `MusicFileStatus.ACTIVE`.
    - Reuse `rateLimiterService.tryAcquire("ratelimit:presigned:$userId", 120, Duration.ofMinutes(1))` (matching `/play` presigned URL rate limiting).
    - Generate presigned GET URL via `storageService.generatePresignedGetUrl(musicFile.storageKey)` **without** calling `incrementPlayCount()`.
    - Return `AudioPreviewResponse(musicFileId = musicFile.id, durationMs = musicFile.durationMs, previewUrl = previewUrl)`.
  - Keep `WaveformResponse.previewUrl` populated in `getWaveform(...)` for backward compatibility.
- **Controller (`AudioEditorController.kt`):**
  - Add `@GetMapping("/{id}/preview")` delegating to `audioEditorService.getPreviewUrl(user.id, id)`.

### 3.2 Frontend

- **Types & API (`types/audioEditor.ts`, `api/audioEditorApi.ts`):**
  - Add `AudioPreviewResponse { musicFileId: number; durationMs: number | null; previewUrl: string; }`.
  - Add `audioEditorApi.getPreview(musicFileId: number): Promise<AudioPreviewResponse>`.
- **Shared Component (`organisms/audio-editor/WaveformTrimmer.tsx`):**
  - Keep props domain-agnostic (no domain imports; `AudioEditorMockup` stays untouched with defaults):
    - `waveformStatus?: 'ready' | 'loading' | 'error'` (default `'ready'`)
    - `waveformErrorMessage?: string | null`
    - `onRetryWaveform?: () => void`
  - Inside the `h-32` waveform viewport (`div.relative.rounded-xl`):
    - `'loading'`: render symmetric skeleton bars using `Skeleton` + centered overlay (`Spinner` + `"오디오 파형을 분석하고 있습니다..."`). Disable zoom buttons and canvas/handle pointer interactions (`!isWaveformReady`).
    - `'error'`: render localized error message + `"다시 시도"` button (`onRetryWaveform`) inside the `h-32` viewport.
    - `'ready'`: render `<canvas>` + active selection border + start/end drag handles.
  - Keep the bottom time inputs (`시작` / `종료` `mm:ss.s` + `0.1s` nudge buttons) and live timeline pill active whenever `!disabled && durationMs > 0`, independent of `waveformStatus`.
- **Editor Modal (`pages/library/editor/AudioEditorModal.tsx`):**
  - Run two independent `useQuery` calls:
    - `['audio-preview', track.id]` -> `audioEditorApi.getPreview(track.id)`
    - `['audio-waveform', track.id, 400]` -> `audioEditorApi.getWaveform(track.id, 400)`
  - Compute `durationMs = waveform?.durationMs ?? previewData?.durationMs ?? track.durationMs ?? 0`.
  - Compute `previewUrl = previewData?.previewUrl ?? waveform?.previewUrl ?? null`.
  - Remove the top-level blocking conditional around `WaveformTrimmer`, `EditorTransportBar`, `VolumeControls`, and Save Mode options so all sections render immediately.
  - `EditorTransportBar`: pass `disabled={isSaving || !previewUrl}` for playback controls only if `previewUrl` is still resolving, or disable only when `!previewUrl` / `isSaving` (and keep `구간 초기화` working whenever `durationMs > 0`).
  - `Space` shortcut: enable whenever `previewUrl && !isSaving && !isOverwriteConfirmOpen` (no longer gated on `waveform`).
  - Footer buttons:
    - `전체 초기화`: `disabled={isSaving || durationMs <= 0}`
    - Submit button: `disabled={isSaving || durationMs <= 0 || isSyncingTags}`
    - Edge case: if `track.durationMs` is `null`/`0` and `previewData.durationMs` is also `null`, `durationMs` stays `0` until `waveform` probes it; trim range, fade sliders (max 0), reset, and submit safely stay disabled while `gainDb`, save mode, and `copyTitle` remain editable.
