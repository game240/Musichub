# Landing AI Lyrics Sync Adjustment Demo Implementation Plan

- [x] Write design specification (`docs/superpowers/specs/2026-12-19-landing-ai-lyrics-sync-demo-design.md`)
- [x] Update `frontend/src/components/pages/landing/components/AiLyricsMockup.tsx`:
  - [x] Extend `CYCLE_DURATION_MS` to `12000` (`12.0s`) and add `SYNC_MOVING_START_MS`, `SYNC_PRESSING_START_MS`, and `SYNC_APPLIED_MS` milestones
  - [x] Derive `syncCursorPhase` (`idle` / `moving` / `pressing`) and `effectiveOffsetSec` (`autoOffsetSec` vs `manualOffsetSec`) cleanly from `elapsedMs`
  - [x] Replace the `ready` bottom footer row with a slim 1-row sync bar (`싱크`, offset readout, `-0.5s`, `+0.5s`) using `cn()` and Tailwind v4 canonical classes
  - [x] Reuse an inline pointer cursor SVG anchored to the `+0.5s` button wrapper for `syncCursorPhase` (`moving` / `pressing`)
  - [x] Update `handleResetDemo` to reset `manualOffsetSec`, `manualLineIdx`, and `elapsedMs` back to `0`
- [x] Verify with `prettier --check`, `npm run lint`, and `npm run build` (including SSR prerender)
