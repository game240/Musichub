# Navigation Flow & Route Enhancement Implementation Plan

- **Date:** 2026-11-29
- **Topic:** Seamless Navigation Between About, Privacy, Terms, and Login Pages
- **Branch:** `fix/navigation-flow`

---

## Task Checklist

- [x] **Phase 1: Legal Layout & Navigation Tabs**
  - [x] Update `LegalLayout.tsx` to support tab switching between Terms and Privacy.
  - [x] Add clickable brand logo returning home.
  - [x] Change bottom button label from "로그인 화면으로 이동" to "이전 화면으로 돌아가기".
  - [x] Connect `onNavigateLegal` in `PrivacyPolicyPage.tsx` and `TermsOfServicePage.tsx`.

- [x] **Phase 2: App.tsx Routing & Scroll Restoration**
  - [x] Add `window.scrollTo(0, 0)` on `currentRoute` change.
  - [x] Track origin route (`originRoute`) so `onBack` from legal pages returns to `/login`, `/about`, or `/`.
  - [x] Promote `/login` to top-level route (independent of `isAuthenticated`).
  - [x] Provide `onLoginSuccess` handler to transition route to `/` upon successful login.
  - [x] Pass `currentUser={user}` to `LoginPage`.

- [x] **Phase 3: LoginPage Awareness & Session Transition**
  - [x] Accept `currentUser`, `onLoginSuccess`, and `onBackToLibrary` props.
  - [x] Add banner card when `currentUser` is present with quick link to library.
  - [x] In `handleLogin`, `handleGoogleSuccess`, and `handleDevBypass`, invoke `onLoginSuccess()`.
  - [x] Clear player state and query cache when switching accounts.

- [x] **Phase 4: Landing Header Dead Link & Auth Awareness**
  - [x] Remove `#features` link from `navLinks` in `LandingHeader.tsx`.
  - [x] Show "내 보관함으로 이동" when user is authenticated.

- [x] **Phase 5: Verification & Verification Checks**
  - [x] Run `npm --prefix frontend run build`.
  - [x] Run `npm --prefix frontend run lint`.
  - [x] Run `npm --prefix frontend run format:check`.
