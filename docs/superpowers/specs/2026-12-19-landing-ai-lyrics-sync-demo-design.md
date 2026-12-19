# Landing AI Lyrics Sync Adjustment Demo Design

## Summary

Extend the `ready` phase of `AiLyricsMockup.tsx` so visitors see not only AI lyrics generation, but also an animated `+0.5s` sync offset adjustment that updates all lyric timestamps in place without expanding the card height or introducing visual clutter.

## Layout & Visual Structure

- Replace the bottom instruction row inside `AiLyricsMockup.tsx`'s `ready` state with a single compact sync control bar matching `PlayerLyricsOverlay.tsx`:
  - Left: `싱크` label + offset readout (`+0.0s` or `+0.5s`, highlighted in `#a5aef3` when non-zero)
  - Right: `-0.5s` / `+0.5s` interactive buttons (`+0.5s` wrapper holds the `relative` animated pointer cursor so positioning remains responsive across all viewports)
- Maintain `min-h-56` container height across `empty`, `fetching`, and `ready` phases to prevent layout shift.

## Animation Timeline (`12.0s` unified loop)

1. `0.0s ~ 0.9s` (`empty`): Empty state waiting for auto-trigger
2. `0.9s ~ 1.65s` (`moving`): Cursor glides onto `AI 가사 찾기`
3. `1.65s ~ 1.93s` (`pressing`): Button press + ping feedback
4. `1.93s ~ 3.28s` (`fetching`): `AI 생성 중` with 4-line skeleton
5. `3.28s ~ 12.0s` (`ready`):
   - `3.28s ~ 5.6s`: 4 lyric lines reveal sequentially and highlight line `0 -> 1`
   - `5.6s ~ 6.4s`: Animated cursor glides onto `+0.5s` button
   - `6.4s ~ 6.7s`: `+0.5s` button presses (`scale-95` + ping), applying `+0.5s` offset
   - `6.7s ~ 12.0s`: Offset displays `+0.5s` and all lyric timestamps shift (`00:12.40 -> 00:12.90`, etc.) with a brief timestamp highlight; resets cleanly to `0.0s` (`empty`, `+0.0s` offset) at `12.0s`

## Manual Controls

- Clicking any lyric line or `-0.5s` / `+0.5s` directly pauses the auto-loop (`isAutoLoopPaused = true`) and preserves the user's chosen line and offset.
- Clicking `다시 시연` (`RotateCcw`) resets `elapsedMs`, `manualLineIdx`, and `manualOffsetSec` back to `0` (`empty`) and resumes the full sequence.
