# Design: AI Lyrics Fetch & Auto-Timeline (Original First, Extensible for Translation)

- **Date:** 2026-12-16
- **Branch:** `feat/ai-lyrics-fetch`
- **Target Components:**
  - Backend:
    - `backend/src/main/kotlin/com/musichub/backend/domain/lyrics/` (new domain package: `LyricsAutoFetchController`, `LyricsAutoFetchService`, `LrclibClient`, `GeminiLyricsClient`, `AudioChunker`, `LrcPostProcessor`)
    - `backend/src/main/kotlin/com/musichub/backend/domain/music/MusicFileService.kt` (reuse metadata update / `TagSyncStatus` sync pipeline)
    - `backend/src/main/resources/application.yml` & `application-secret.yml.example` (`musichub.lyrics.*`, `musichub.ai.gemini.*`)
  - Frontend:
    - `frontend/src/api/lyricsApi.ts`
    - `frontend/src/types/lyrics.ts`
    - `frontend/src/stores/tagSyncStore.ts`
    - `frontend/src/components/organisms/FloatingTagSyncWidget.tsx`
    - `frontend/src/components/organisms/EditMetadataModal.tsx`
    - `frontend/src/components/pages/player/lyrics/lrcParser.ts`
    - `frontend/src/components/pages/player/lyrics/LyricsViewer.tsx`
    - `frontend/src/components/pages/player/lyrics/PlayerLyricsOverlay.tsx`
    - `frontend/src/components/pages/player/lyrics/LyricsAutoFetchModal.tsx`
    - `frontend/src/components/pages/player/lyrics/LyricsJobProgressModal.tsx`

---

## 1. Background & Problem Statement

Musichub now has a Now Playing & Lyrics overlay (`PlayerLyricsOverlay`, `LyricsViewer`, `lrcParser`) and persists `MusicFile.lyrics` into PostgreSQL as well as ID3v2.3 `FieldKey.LYRICS` (`USLT` for MP3) via `JaudiotaggerMetadataWriter`. However, users must currently find and paste lyrics or LRC timestamps manually.

Key technical challenges when automating lyrics + timeline retrieval:
1. **Multilingual / Alias Mismatch**: A track stored as romanized or localized metadata (e.g. an English/Korean title or artist alias) often fails exact lookup on open LRC databases unless canonical/original-script variants are queried.
2. **Hallucination & Timestamp Drift**: Asking a text-only LLM for lyrics/timestamps produces fabricated lyrics or inaccurate `[mm:ss.xx]` values, and passing a full 3-5 minute audio file to a multimodal LLM in one shot suffers from progressive timestamp drift.
3. **Long-Running Async UX**: Audio download, `ffmpeg` chunking, and AI alignment can take 5-25 seconds, requiring non-blocking background execution where users can inspect step-by-step progress at any time.
4. **Future Translation Extensibility**: The initial release targets **original lyrics only**, while keeping the pipeline, API contract, and LRC parser ready to layer on translated lyrics (`원문 + 해석`) separately later without breaking stored data.

---

## 2. Goals & Non-Goals

### Goals
- **G-1 (LRCLIB-First, 2-Pass Metadata Lookup)**:
  - Query free LRCLIB API first (`Pass 1`); only invoke a lightweight Gemini model for artist/title variant normalization when Pass 1 misses (`Pass 2`).
- **G-2 (Audio-Backed AI Fallback with Chunked Alignment)**:
  - When LRCLIB lacks the track or only has unsynced `plainLyrics` (or when LRCLIB duration diverges significantly from `MusicFile.durationMs`, e.g. user-trimmed audio), download audio from R2, preprocess and chunk via `ffmpeg` (16kHz mono, 45-60s segments), and run Gemini Flash audio alignment/transcription (`Pass 3`).
- **G-3 (Non-Blocking Async Job + Inspectable Progress Modal)**:
  - Follow Musichub's `AudioEditorService` async job + `useTagSyncStore` / `FloatingTagSyncWidget` pattern.
  - Let users click the floating widget card or an active-job indicator in `PlayerLyricsOverlay` / `EditMetadataModal` at any time to open a live progress modal showing current stage, step logs, source attribution, and completion preview/apply controls.
- **G-4 (Original-First Storage + Translation Extensibility)**:
  - Store fetched original LRC directly in `MusicFile.lyrics` and sync to R2 audio tags (`FieldKey.LYRICS` / `USLT`).
  - Design `LyricsFetchMode` (`ORIGINAL` active now; extensible for future `BILINGUAL` / standalone `TRANSLATION_OVERLAY`), and extend `lrcParser.ts` + `LyricsViewer.tsx` to understand standard same-timestamp bilingual LRC lines so manual bilingual paste works immediately and future AI translation plugs in seamlessly.
- **G-5 (Cost & Abuse Protection)**:
  - Enforce per-user rate limiting via `RateLimiterService`, concurrency cap via `Semaphore`, and short-lived caching of external lookup results.

### Non-Goals
- Automatic AI translation generation in this iteration (kept extensible for a follow-up phase).
- Separate database columns or real-time original/bilingual toggle state (selected output is saved directly to `MusicFile.lyrics`).
- Separate Python GPU worker (`WhisperX` / `Demucs`); all backend execution remains within the existing Spring Boot + `ffmpeg` container.

---

## 3. Backend Architecture & Pipeline

### 3.1 Configuration (`application.yml` & `application-secret.yml`)
- `musichub.ai.gemini.api-key`: `${GEMINI_API_KEY:}`
- `musichub.ai.gemini.base-url`: `https://generativelanguage.googleapis.com/v1beta`
- `musichub.ai.gemini.query-model`: `gemini-3.5-flash-lite` (unified lightweight model for Pass 2 query normalization)
- `musichub.ai.gemini.audio-model`: `gemini-3.5-flash-lite` (unified audio-capable model for Pass 3 audio transcription/alignment)
- `musichub.ai.gemini.max-validation-retries`: `1` (on output validation failure, retry once with the same `gemini-3.5-flash-lite` model before failing)
- `musichub.lyrics.lrclib-base-url`: `https://lrclib.net/api`

If `GEMINI_API_KEY` is blank, Pass 0 + Pass 1 (LRCLIB direct lookup) still work, while Pass 2/3 fail gracefully with a clear message (`AI 가사 서비스가 설정되지 않았습니다.`).

### 3.2 Multi-Pass Lyrics & Timeline Pipeline

#### Pass 0: Rule-Based Pre-processing (Zero Cost)
- Accept user-confirmed `title` and `artist` from the request (pre-filled from `MusicFile.title` / `MusicFile.artist`, editable in the modal before starting).
- Strip common filename/platform noise (`(Official Audio)`, `[MV]`, `[Lyrics]`, trailing track numbers, extra brackets) to form a clean query pair while keeping the raw values as backup.

#### Pass 1: LRCLIB Direct Lookup (Free, Fast)
1. Call `GET /api/get?track_name=...&artist_name=...&album_name=...&duration=...` (duration in seconds, omitted if `durationMs == null`).
2. If no match, call `GET /api/search?q=<artist> <title>` and select the best candidate whose `duration` is within `±3s` of `MusicFile.durationMs` (preferring entries with non-empty `syncedLyrics`).
3. **Branching on Pass 1 result**:
   - `syncedLyrics` found and duration matches within tolerance (`±4s` or `durationMs == null`): **Complete immediately** (`source = LRCLIB`).
   - Only `plainLyrics` found, OR `syncedLyrics` exists but track duration differs by `> 4s` (likely edited/trimmed audio): retain `plainLyrics` (or stripped text from `syncedLyrics`) as **verified original text** and proceed directly to **Pass 3 (Alignment Only)**.
   - No result: proceed to **Pass 2**.

#### Pass 2: AI Query Normalization -> LRCLIB Re-Lookup
- Call lightweight Gemini (`query-model`) with Structured JSON Output (`responseMimeType: "application/json"`) to generate up to 3-4 canonical search candidates (`artist`, `title`) across original script, romanization, and common aliases.
- Query LRCLIB (`/api/get` then `/api/search` with duration check) for those candidates.
- Same branching as Pass 1:
  - Valid `syncedLyrics` -> **Complete** (`source = LRCLIB_AI_NORMALIZED`).
  - `plainLyrics` or duration-mismatched lyrics -> retain verified text and proceed to **Pass 3 (Alignment Only)**.
  - Still nothing -> proceed to **Pass 3 (Full Transcription + Alignment)**.

#### Pass 3: `ffmpeg` Audio Chunking + Gemini Flash Alignment
1. Download the audio object from R2 to a temporary directory (cleaned up in `finally`).
2. Transcode via `ffmpeg` to lightweight 16kHz mono MP3/OGG (`-ac 1 -ar 16000 -b:a 32k`) to minimize upload/token overhead (~25 audio tokens/sec).
3. Split into overlapping 45-60s chunks via `ffmpeg` (`-f segment -segment_time 50` or silence-aware split points with ~3s overlap) so cumulative timestamp drift does not build up on 3-5 minute tracks.
4. **Two execution modes**:
   - **Alignment Only** (verified `plainLyrics` already obtained from LRCLIB): Provide the full original lyrics and each chunk's `[startOffsetSec, endOffsetSec]` window to `audio-model` (`gemini-3.5-flash-lite`), requesting strict JSON `{ lines: [{ lineIndex, timeSec }] }` anchored to vocal onset.
   - **Transcription + Alignment** (no lyrics found anywhere): First run `audio-model` (`gemini-3.5-flash-lite`) with Google Search grounding enabled (`tools: [{ google_search: {} }]`) to verify/retrieve the original lyric lines if metadata is reliable, then align against chunked audio (or fall back to pure chunked audio transcription when no web lyrics exist), merging & deduplicating overlap boundaries.
5. **Post-processing, Validation & Single Retry (`LrcPostProcessor`)**:
   - Enforce monotonically non-decreasing timestamps within `[0, durationSec]`.
   - Detect instrumental tracks / silence hallucinations (reject empty or repetitive non-lyric noise).
   - If chunk/alignment output fails structural or monotonicity validation, retry **once** using the same `gemini-3.5-flash-lite` model (with smaller chunking or strict re-prompt); if the retry also fails validation, mark the job `FAILED` with a clear message instead of saving corrupted timestamps.
   - Format output as standard LRC (`[mm:ss.xx]line`).
   - Add metadata header `[by:Musichub AI]` cleanly ignored by `lrcParser.ts`.

### 3.3 Async Job State & API Contract

Follow `AudioEditorController` / `AudioEditorService` conventions:

- **Endpoints**:
  - `POST /api/music-files/{id}/lyrics/auto-fetch` -> `202 Accepted`
    - Request body:
      ```json
      {
        "title": "string (optional override)",
        "artist": "string (optional override)",
        "mode": "ORIGINAL",
        "applyStrategy": "AUTO_IF_EMPTY"
      }
      ```
      - `mode`: `ORIGINAL` (enum designed to accept `BILINGUAL` or `TRANSLATION_ONLY` later)
      - `applyStrategy`: `AUTO_IF_EMPTY` | `PREVIEW_ONLY`
  - `GET /api/music-files/lyrics-jobs/{jobId}` -> `200 OK`
  - `POST /api/music-files/lyrics-jobs/{jobId}/apply` -> `200 OK` (commits `previewLyrics` to `MusicFile.lyrics` + triggers R2 tag sync when user confirms overwrite or preview)
  - `GET /api/music-files/{id}/lyrics/active-job` -> `200 OK` (or `204 No Content`) so reopening `PlayerLyricsOverlay` or refreshing recovers active job state cleanly.
  - `GET /api/music-files/lyrics/quota` -> `200 OK` returning `{ remaining, limit, resetAfterSeconds }` so the UI can display remaining count and a live reset timer directly on/beside the lyrics fetch buttons.

- **Job Statuses (`LyricsFetchStage`)**:
  - `QUEUED`
  - `SEARCHING_DB`
  - `NORMALIZING_QUERY`
  - `PREPARING_AUDIO`
  - `ALIGNING_TIMELINE`
  - `SAVING`
  - `COMPLETED`
  - `FAILED`

- **Response DTO (`LyricsFetchJobResponse`)**:
  - `jobId`, `musicFileId`, `mode`, `status` (`LyricsFetchStage`)
  - `source`: `LRCLIB` | `LRCLIB_AI_NORMALIZED` | `AI_AUDIO` | `null`
  - `autoApplied`: `boolean` (true if original lyrics were empty and backend auto-saved upon completion)
  - `previewLyrics`: `string | null` (available once `COMPLETED`)
  - `steps`: `List<LyricsJobStepLog>` (`{ stage, label, detail, status: 'pending' | 'active' | 'done' | 'skipped' | 'failed', timestamp }`)
  - `musicFile`: `MusicFileDto | null` (returned when `autoApplied = true` or after `/apply`)
  - `errorMessage`: `string | null`

- **Rate Limit & Concurrency**:
  - `RateLimiterService`: Enforce a unified per-user quota (`15 requests / 10 minutes`) right at the start of `POST /api/music-files/{id}/lyrics/auto-fetch` (blocking the entire auto-fetch pipeline including Pass 1 LRCLIB lookup when exhausted). Return HTTP `429 Too Many Requests` with `Retry-After` via `RateLimitExceededException`.
  - Expose `getQuotaStatus(userId)` (`remaining`, `limit`, `resetAfterSeconds`) via `RateLimiterService` / `GET /api/music-files/lyrics/quota` (computed from the active Caffeine window expiry).
  - Bounded `Executor` + `Semaphore` (e.g. max 3 concurrent audio jobs) and Caffeine/in-memory TTL cache (`15 minutes`) for completed job records.

---

## 4. LRC Format & Extensibility for Future Translation

Even though AI translation is deferred, the storage format and parser will cleanly accommodate bilingual LRC immediately:

### 4.1 Bilingual-Ready `lrcParser.ts` & `LyricsViewer.tsx`
- Standard LRC convention for bilingual lyrics uses matching timestamps on consecutive lines without requiring any proprietary header (some tools write standard editor metadata like `[re:LRCGET]` or `[by:Musichub AI]`, which `lrcParser.ts` already ignores):
  ```lrc
  [00:12.40]Original lyric line
  [00:12.40]Translated lyric line
  ```
- Extend `SyncedLyricLine` in `lrcParser.ts`:
  ```ts
  export interface SyncedLyricLine {
    timeSec: number;
    text: string;
    translation?: string;
  }
  ```
- When two consecutive parsed lines share the same `timeSec` (`|a - b| < 0.01`) and neither is blank, `parseLyrics` merges them into `{ timeSec, text: first, translation: second }` so `findActiveLineIndex` highlights both original and translation together inside one line button in `LyricsViewer.tsx`. Standard single-line LRC and existing tracks remain 100% backward compatible.

### 4.2 Future Extension Hook (`applyTranslation` / `TRANSLATION_ONLY` Mode)
- Because `LyricsFetchJobRequest.mode` and `LyricsFetchJobResponse` use an extensible enum (`ORIGINAL`, future `TRANSLATION_ONLY` / `BILINGUAL`), adding a separate "번역 가사 추가" feature later only needs:
  1. Reading the already-saved original LRC from `MusicFile.lyrics`,
  2. Running Gemini Flash (+ optional Search Grounding) to map 1:1 translations onto the existing timestamped lines,
  3. Writing standard same-timestamp 2-line LRC back — zero refactoring of the original-fetch pipeline or `LyricsViewer`.

---

## 5. Frontend UI & Async UX Design

### 5.1 Entry Points
1. **`PlayerLyricsOverlay.tsx` & `LyricsViewer.tsx`**:
   - Header: `"AI 가사 가져오기"` button next to `"가사 수정"` (or `"가사 생성 중 (확인)"` pill when a job is active for the current track).
   - Empty state in `LyricsViewer.tsx`: Primary/secondary CTA pair (`"AI 가사 가져오기"` + `"직접 입력하기"`).
2. **`EditMetadataModal.tsx`**:
   - Compact `"AI로 채우기"` action button in the lyrics field header row.

### 5.2 `LyricsAutoFetchModal.tsx` (Launch Modal)
- **Entry Buttons (`PlayerLyricsOverlay`, `LyricsViewer`, `EditMetadataModal`) & Launch CTA (`LyricsAutoFetchModal`)**:
  - Fetch quota via React Query (`['lyrics-quota']`) and run a lightweight client-side 1-second countdown synced from `resetAfterSeconds` when `remaining < limit` (auto-refetching quota when countdown reaches `0`).
  - Display **both** remaining count and reset timer directly on the lyrics fetch button (e.g., `"AI 가사 가져오기 12/15 (09:42)"`), and inside `LyricsAutoFetchModal`'s submit button.
  - When `remaining === 0`, disable the fetch buttons (blocking all auto-fetch including Pass 1) while showing the live reset timer (`"제한됨 (0/15, 04:18)"`) and keeping manual `"가사 입력하기"` available.
- Pre-filled, editable inputs for **곡 제목** (`title`) and **아티스트** (`artist`) so users can fix filename-style titles before searching.
- **가사 유형** selector:
  - `원문 가사 (자동 타임라인)` — active default.
  - Note/placeholder slot (`번역 가사는 추후 별도 추가 기능으로 확장 예정`) or clean extensible layout without broken controls.
- Notice if existing lyrics are present: `"기존 가사가 있어 완료 후 미리보기를 확인한 뒤 적용합니다."`
- Submitting starts the job (`POST /api/music-files/{id}/lyrics/auto-fetch`), registers it in `useTagSyncStore`, closes the launch modal (or transitions smoothly to the progress modal if the user stays), and lets the user keep listening/browsing.

### 5.3 `tagSyncStore.ts` + `FloatingTagSyncWidget.tsx` + `LyricsJobProgressModal.tsx`
- Extend `SyncTaskKind`: `'tag' | 'audio-edit' | 'lyrics-ai'`.
- Store `lyricsJobId`, `lyricsStage`, `lyricsSteps`, `autoApplied`, and `previewLyrics` on the task item.
- **Always-Inspectable Progress**:
  - **Floating Widget (`FloatingTagSyncWidget.tsx`)**: Displays current stage summary (e.g. `"LRCLIB 가사 검색 중..."`, `"AI 표기 보정 중..."`, `"음원 타임라인 정렬 중..."`). Clicking anywhere on the `'lyrics-ai'` card opens `LyricsJobProgressModal` for that `jobId`.
  - Unlike `'tag'` tasks that auto-dismiss 3.5s after completion, `'lyrics-ai'` tasks stay clickable in the widget until dismissed (or auto-dismiss after a longer interval only when `autoApplied === true`, while `autoApplied === false` stays pinned as `"가사 적용 대기 중"`).
- **`LyricsJobProgressModal.tsx`**:
  - Step-by-step timeline showing each stage (`pending` / `active` / `done` / `skipped` / `failed`), source badge (`LRCLIB`, `LRCLIB (표기 보정)`, `AI 오디오 정렬`), and detail log messages.
  - Can be closed at any time while the job runs in the background and reopened from the floating widget or `PlayerLyricsOverlay`.
  - On `COMPLETED`:
    - If `autoApplied === true`: shows success summary + quick `"가사 보기"` / `"싱크 미세조정"` or `"되돌리기"` option, and invalidates `['music-file', id]`.
    - If `autoApplied === false` (existing lyrics existed): shows LRC preview + `"적용하기"` button calling `POST /api/music-files/lyrics-jobs/{jobId}/apply` followed by `useTagSyncStore.getState().startSync(...)` to write ID3 tags.

---

## 6. Verification Plan

- **Backend**:
  - Unit tests for Pass 0 query cleanup, LRCLIB duration filtering, `LrcPostProcessor` monotonicity/formatting, and job state transitions (mocked `LrclibClient` & `GeminiLyricsClient`).
  - `./gradlew test` in `backend/`.
- **Frontend**:
  - `lrcParser.ts` tests/checks covering standard LRC, standard same-timestamp bilingual paired lines, `[offset:]`, and backward compatibility.
  - Static checks: `pnpm --dir frontend exec tsc --noEmit`, `pnpm --dir frontend run lint`, `pnpm --dir frontend run format:check`, `pnpm --dir frontend run build`.
  - StyleSeed review (`ss-build` / `ss-review` / `ss-verify`) on the new modals (`LyricsAutoFetchModal`, `LyricsJobProgressModal`) and updated `FloatingTagSyncWidget` / `PlayerLyricsOverlay`.
