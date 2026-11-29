# Landing Page Responsive Design Fix Specification

- **Date:** 2026-11-28
- **Topic:** Comprehensive Responsive Design Fixes for Product Landing Page
- **Target:** `frontend/src/components/pages/landing/`
- **Status:** Proposed

---

## 1. Overview & Problem Statement

Music Hub provides a modern, Linear-style dark aesthetic landing page (`LandingPage.tsx` and sub-components in `components/pages/landing/`).
While the desktop (>1024px) layout renders cleanly, systematic responsive analysis across breakpoints revealed several visual bugs, dead links, layout shifts, and overflow risks:

1. **Comparison Matrix Mobile Header Glitch (`LandingSolution.tsx`)**:
   - The comparison table header container is defined as `grid grid-cols-1 md:grid-cols-12`.
   - Columns 2, 3, and 4 are hidden with `hidden md:block`, but the container itself remains visible on mobile.
   - On screens < 768px, an isolated header row containing only the text `"비교 항목"` is displayed with a bottom border, disconnected from the content.
   - The trust note icon `<Shield />` lacks `flex-shrink-0`, causing it to squish into an oval on narrow screens when text wraps.
2. **Mobile Drawer & Transparent Header Separation (`LandingHeader.tsx`)**:
   - `<header>` has fixed heights `h-16` / `h-14`. When mobile menu is opened at the top of the page (`!isScrolled`), the top 64px header is transparent while the dropdown drawer is opaque `bg-[#0c0d0e]/95`, creating a visually broken, disjointed top bar.
   - The drawer lacks scroll containment (`max-h-[calc(100vh-4rem)] overflow-y-auto`) and a backdrop overlay for outside dismissals.
3. **Dead Navigation Link ('주요 기능' / #features)**:
   - `LandingHeader.tsx` includes `{ label: '주요 기능', href: '#features' }` in `navLinks`.
   - In `LandingPage.tsx`, `<LandingFeatures />` is commented out. Clicking "주요 기능" fails silently.
4. **Tablet (768px - 1023px) Density & Card Squeezing**:
   - Navigation links and action buttons in `LandingHeader.tsx` switch to desktop mode at `md:` (768px), leaving <2px of horizontal clearance and risking overlap on standard tablet viewports.
   - In `LandingHowItWorks.tsx`, `md:p-8` inside a 3-column grid leaves only 162px of text content width, causing Korean text to break into unnatural 2-word vertical lines.
5. **Small Mobile (<= 360px) Header Collisions & Overflow**:
   - In `PlayerMockup.tsx`, the fixed `h-10` window header shows both `Music Hub • Direct Cloud Stream` and a live waveform indicator with badge, colliding on screens <= 360px.
   - In `LandingHero.tsx`, the top pill badge text lacks break handling on 320px devices.
   - Player mockup volume slider occupies valuable horizontal space on mobile where hardware buttons are standard.

---

## 2. Goals & Non-Goals

### Goals
- **Eliminate All Visual Glitches**: Fix the mobile table header, restore solid backdrop continuity when mobile menu is open, and prevent icon squishing.
- **Flawless Breakpoint Scaling**:
  - Small mobile (320px - 375px): Zero horizontal scroll, graceful text truncation/wrapping, compact header bars.
  - Standard mobile (376px - 767px): Clear card grouping in comparison rows, full-featured drawer with backdrop overlay.
  - Tablet (768px - 1023px): Clean header spacing (`lg:flex` or compact tablet gaps), proportional card padding (`p-6 lg:p-8`).
  - Desktop (>1024px): Preserved sleek Linear dark aesthetic.
- **Functional Integrity**: Re-enable `<LandingFeatures />` in `LandingPage.tsx` with smooth scroll anchor support for `#features`.
- **Architectural Conformance**: Keep all screen components localized inside `components/pages/landing/`.

### Non-Goals
- Changing brand color tokens or dark theme aesthetic.
- Introducing external UI animation libraries.

---

## 3. Detailed Component Specifications

### 3.1 `LandingSolution.tsx`
- **Table Header**: Change container from `grid grid-cols-1 md:grid-cols-12` to `hidden md:grid md:grid-cols-12`.
- **Mobile Row Layout**:
  - Category header: wrap with clear styling (`bg-white/[0.02] border-b border-white/[0.04] text-xs font-semibold uppercase tracking-wider`).
  - Items: maintain clear badges (`내 기기 직접 보관`, `일반 스트리밍`, `Music Hub`), with `Music Hub` row clearly highlighted as the recommended card.
- **Trust Note**:
  - Add `flex-shrink-0` to `<Shield className="w-4 h-4 text-[#5e6ad2] flex-shrink-0" />`.
  - Ensure `text-center sm:text-left` and flexible text wrapping.

### 3.2 `LandingHeader.tsx`
- **Header Background**:
  - Set background to `bg-[#08090a]/95 backdrop-blur-xl border-b border-white/[0.08]` whenever `isScrolled || isMobileMenuOpen`.
- **Mobile Drawer**:
  - Wrap drawer in a fixed backdrop overlay with click-to-close behavior.
  - Set `max-h-[calc(100vh-4.5rem)] overflow-y-auto` to handle landscape orientation smoothly.
- **Responsive Nav Switch**:
  - Refine desktop nav breakpoint to `lg:flex` (or `md:gap-3 lg:gap-6` with `hidden md:flex`) so tablet viewports (768px-1023px) have generous breathing room.

### 3.3 `LandingPage.tsx`
- **Restore Features Section**:
  - Uncomment `<LandingFeatures />` so `#features` scrolls properly to the 3-pillar feature breakdown.
- **CTA Typography**:
  - Replace rigid `<br />` with `<br className="hidden sm:inline" />` and add `break-keep` to prevent awkward word breaks on narrow viewports.

### 3.4 `PlayerMockup.tsx` & `LandingHero.tsx`
- **PlayerMockup Header**:
  - In window header: `<span className="hidden sm:inline text-neutral-600">•</span> <span className="hidden sm:inline text-neutral-500">Direct Cloud Stream</span>`.
  - Volume slider: add `hidden sm:flex` on lines 179-184.
- **LandingHero Badge**:
  - Add `max-w-full text-center break-keep` to top pill badge.

### 3.5 `LandingHowItWorks.tsx` & `LandingProblem.tsx`
- **Tablet Padding**:
  - Adjust card padding from `p-6 md:p-8` to `p-6 lg:p-8` in `LandingHowItWorks.tsx`.
  - Add `break-keep` to card titles to ensure clean Korean typography.

---

## 4. Verification Plan

1. **TypeScript & Build**: Run `npm --prefix frontend run build` to confirm clean compilation.
2. **Linting & Formatting**: Run `npm --prefix frontend run lint` and `npm --prefix frontend run format:check`.
3. **Responsive Viewport Verification**:
   - 320px (iPhone SE 1st gen): Verify zero horizontal overflow and no clipped text.
   - 375px / 390px (iPhone standard): Verify comparison table cards, player mockup, and mobile drawer.
   - 768px (iPad portrait): Verify header nav spacing, problem cards, and how-it-works cards.
   - 1280px (Desktop): Verify full comparison matrix and desktop layout.
