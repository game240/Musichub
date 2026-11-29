# Landing Page Responsive Design Fix Implementation Plan

- **Date:** 2026-11-28
- **Topic:** Comprehensive Responsive Design Fixes for Product Landing Page
- **Spec:** [docs/superpowers/specs/2026-11-28-landing-page-responsive-fix-design.md](file:///c:/vscode/Musichub/docs/superpowers/specs/2026-11-28-landing-page-responsive-fix-design.md)
- **Status:** Completed
- **Branch:** `feat/landing-page-responsive-fix` cut from `dev`

---

## 1. Execution Strategy & Architectural Rules

1. **Rule Compliance (`AGENTS.md`)**:
   - `main`: default branch, only verified releasable commits.
   - `dev`: primary development branch.
   - `feat/*`: feature branches cut from `dev`, merged back with `--no-ff`.
   - Commit messages: `type: subject` (e.g. `fix: resolve responsive design issues on landing page`).
   - Verification before claiming completion: run build and lint.
   - Do not push to remote without being asked; do not release.
2. **Component Architecture (`AGENTS.md`)**:
   - Screen tree: `frontend/src/components/pages/landing/`
   - Keep all changes strictly scoped to landing components.
   - Adhere to Linear dark theme aesthetic.

---

## 2. Step-by-Step Milestones

### Milestone 1: Git Branch Preparation
- [x] Create feature branch `feat/landing-page-responsive-fix` from `dev`.

### Milestone 2: Write Design Specification & Implementation Plan
- [x] Create `docs/superpowers/specs/2026-11-28-landing-page-responsive-fix-design.md`.
- [x] Create `docs/superpowers/plans/2026-11-28-landing-page-responsive-fix.md`.

### Milestone 3: Fix `LandingSolution.tsx` Comparison Table & Shield Icon
- [x] Update table header container from `grid grid-cols-1 md:grid-cols-12` to `hidden md:grid md:grid-cols-12`.
- [x] Add `flex-shrink-0` to the `<Shield />` icon in the trust footer.
- [x] Enhance mobile row card grouping and border treatments.

### Milestone 4: Fix `LandingHeader.tsx` Mobile Drawer, Backdrop & Tablet Nav
- [x] Update header backdrop styling: trigger frosted dark background when `isScrolled || isMobileMenuOpen`.
- [x] Add backdrop overlay for mobile menu with click-outside-to-close behavior.
- [x] Add `max-h-[calc(100vh-3.5rem)] overflow-y-auto` to the mobile drawer.
- [x] Optimize tablet navigation spacing (`md:gap-4 lg:gap-6` and action buttons `md:gap-2 lg:gap-3`).

### Milestone 5: Re-enable `LandingFeatures.tsx` & Fix CTA Typography in `LandingPage.tsx`
- [x] Uncomment `<LandingFeatures />` in `LandingPage.tsx` to fix `#features` anchor.
- [x] Improve CTA text wrapping with `break-keep` and `<br className="hidden sm:inline" />`.

### Milestone 6: Fix `PlayerMockup.tsx` & `LandingHero.tsx` Small-Screen Overflow
- [x] Hide `• Direct Cloud Stream` on mobile in window header.
- [x] Hide volume slider on mobile screens (`hidden sm:flex`).
- [x] Add `max-w-full text-center break-keep` to Hero pill badge.

### Milestone 7: Adjust Tablet Card Padding in `LandingHowItWorks.tsx` & `LandingProblem.tsx`
- [x] Change card padding from `p-6 md:p-8` to `p-6 lg:p-8` in `LandingHowItWorks.tsx`.
- [x] Add `break-keep` to titles in `LandingProblem.tsx` and `LandingHowItWorks.tsx`.

### Milestone 8: Verification & Merge
- [x] Run `npm --prefix frontend run build`.
- [x] Run `npm --prefix frontend run lint` and `npm --prefix frontend run format:check`.
- [ ] Merge `feat/landing-page-responsive-fix` into `dev` using `--no-ff`.
