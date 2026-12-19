# Landing Page AI Lyrics Showcase Design

## Summary

Add a concise AI Lyrics showcase section (`#lyrics-sync`) to `LandingPage.tsx`, focusing cleanly on user-facing value (automatically fetching lyrics for personal/live tracks with AI and viewing synced lyrics during playback) without exposing internal pipeline complexity or quota mechanics.

## Section Flow (`LandingPage.tsx`)

`LandingHero` (`#08090a`) -> `LandingProblem` (`#090a0b`) -> `LandingSolution` (`#08090a`) -> `LandingAudioEditor` (`#090a0b`) -> **`LandingAiLyrics` (`#08090a`)** -> `LandingHowItWorks` (`#090a0b`) -> `LandingFaq` (`#08090a`) -> Final CTA (`#090a0b`).

## Components

1. `components/AiLyricsMockup.tsx`
   - Compact, SSR-safe card featuring track header, simple `AI 가사 찾기` / `가사 가져옴` toggle state, and clickable synced lyric lines.
2. `sections/LandingAiLyrics.tsx`
   - 12-column grid pairing 3 concise capability cards (`lg:col-span-5`) with `AiLyricsMockup` (`lg:col-span-7`).
3. Surrounding updates
   - `LandingHeader.tsx`: add `AI 가사` (`#lyrics-sync`) anchor link.
   - `LandingSolution.tsx`: add concise `가사 지원` row.
   - `LandingHowItWorks.tsx` & `LandingFaq.tsx`: keep alternating section backgrounds and brief AI lyrics mention.
