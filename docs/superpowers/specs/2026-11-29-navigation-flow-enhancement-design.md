# Navigation Flow & Route Enhancement Specification

- **Date:** 2026-11-29
- **Topic:** Seamless Navigation Between About, Privacy, Terms, and Login Pages
- **Target:**
  - `frontend/src/App.tsx`
  - `frontend/src/components/pages/legal/LegalLayout.tsx`
  - `frontend/src/components/pages/legal/PrivacyPolicyPage.tsx`
  - `frontend/src/components/pages/legal/TermsOfServicePage.tsx`
  - `frontend/src/components/pages/auth/LoginPage.tsx`
  - `frontend/src/components/pages/landing/sections/LandingHeader.tsx`
  - `frontend/src/components/pages/landing/LandingPage.tsx`
- **Status:** Approved

---

## 1. Overview & Problem Statement

A thorough audit of user navigation flows across **About (Landing) (`/about` or `/`)**, **Privacy Policy (`/privacy`)**, **Terms of Service (`/terms`)**, and **Login (`/login`)** revealed several critical UX and routing discrepancies:

1. **Premature Ejection from Login Form**:
   - When a user on `/login` clicks legal links ("서비스 이용약관" / "개인정보처리방침") to verify terms before registration, clicking "돌아가기" or "로그인 화면으로 이동" in `LegalLayout` invokes `navigateBack()`, which forcefully routes to `/` (Landing page for unauthenticated visitors) rather than returning to `/login`.
2. **Missing Scroll Restoration**:
   - Clicking footer links on the long landing page leaves `window.scrollY` thousands of pixels down. When routing to Legal or Login, the new view renders deep down or in empty space.
3. **Hardcoded / Inaccurate Legal Page Actions**:
   - `LegalLayout.tsx` bottom button is hardcoded to `"로그인 화면으로 이동"`, even if the user came from the landing page or authenticated library.
   - There are no direct switching tabs between `/privacy` and `/terms`.
   - The brand logo in `LegalLayout` header is an unclickable plain `div`.
4. **Restricted `/login` Access for Authenticated Users**:
   - Currently, `/login` is only evaluated when `!isAuthenticated`. Authenticated users visiting `/login` fall through to `LibraryPage` while the URL stays `/login`.
   - Allowing `/login` access for authenticated users requires an explicit post-login redirect (`onLoginSuccess`) to avoid trapped states, plus clear session awareness in the UI.
5. **Dead Anchor Link in Landing Header**:
   - Header contains `"주요 기능"` (`#features`), but `<LandingFeatures />` is disabled in `LandingPage.tsx`.

---

## 2. Goals & Non-Goals

### Goals
- **Smart Navigation & State Preservation**:
  - Track origin route (`fromRoute`) or use history back so returning from legal documents returns to the exact originating screen (`login`, `about`, or `library`).
- **Scroll Restoration**:
  - Automatically scroll to top (`window.scrollTo(0, 0)`) on every route change in `App.tsx`.
- **Top-Level Independent `/login` Route**:
  - Allow `/login` to render `LoginPage` even if `isAuthenticated === true`.
  - Provide `onLoginSuccess` callback that smoothly navigates to `/` upon login.
  - If already authenticated, show an informative banner ("현재 {user.email} 계정으로 로그인되어 있습니다") with a quick "내 보관함으로 이동" button.
- **Enhanced Legal Document Layout**:
  - Tab navigation between "서비스 이용약관" and "개인정보처리방침".
  - Clickable brand logo returning to home.
  - Context-aware back buttons ("이전 화면으로 돌아가기").
- **Clean Landing Page Navigation**:
  - Remove dead `#features` link from `LandingHeader.tsx`.
  - Show "내 보관함으로 이동" when an authenticated user views the landing page.

### Non-Goals
- Altering the legal text content.
- Replacing the client-side SPA routing system with a third-party router library (like react-router).

---

## 3. Detailed Component Specifications

### 3.1 `App.tsx`
- **Route State & History Tracking**:
  - Maintain `previousRoute: AppRoute` or check `window.history.length` to return to origin screen.
  - On `currentRoute` change: `useEffect(() => { window.scrollTo(0, 0); }, [currentRoute])`.
- **Promote `/login` to Top-Level Route**:
  - Check `if (currentRoute === 'login')` independently of `isAuthenticated`.
  - Pass `currentUser={user}`, `onLoginSuccess={() => { window.history.pushState({}, '', '/'); setCurrentRoute(null); }}`, and `onBackToLanding={navigateBack}`.
- **Smart Legal Navigation**:
  - Pass `onNavigateLegal={(route) => navigateToLegal(route)}` to `LegalLayout`.
  - `onBack` in Legal returns to previous route (`login`, `about`, or `/`).

### 3.2 `LegalLayout.tsx`
- **Header Tabs**:
  - Add segment tabs: `서비스 이용약관` (`/terms`) and `개인정보처리방침` (`/privacy`) allowing instant switching.
- **Brand Logo Link**:
  - Wrap logo with button/anchor calling `onBack` or navigating home.
- **Bottom Action**:
  - Replace hardcoded text with `<span>이전 화면으로 돌아가기</span>`.

### 3.3 `LoginPage.tsx`
- **Props**:
  - `currentUser?: UserDto | null;`
  - `onLoginSuccess?: () => void;`
  - `onBackToLibrary?: () => void;`
- **Session Awareness Card**:
  - If `currentUser` exists: render subtle top card:
    "현재 **{currentUser.email}** 계정으로 로그인되어 있습니다." with `[내 보관함으로 이동]` button.
- **Login Handlers**:
  - On Google / Email / Dev login success, invoke `onLoginSuccess?.()`.
- **Cache Clean-up on User Switch**:
  - If `currentUser` was present and a new user logs in, stop existing playback and clear query cache.

### 3.4 `LandingHeader.tsx` & `LandingPage.tsx`
- **Nav Links**:
  - Remove `{ label: '주요 기능', href: '#features' }` so all header links point to active sections (`#problem`, `#solution`, `#how-it-works`, `#faq`).
- **Authenticated State**:
  - If `isAuthenticated`, header action buttons show `"내 보관함으로 이동"` instead of `"로그인"` / `"무료로 시작하기"`.

---

## 4. Verification Plan

1. **TypeScript & Build**: `npm --prefix frontend run build` (zero errors).
2. **Lint & Formatting**: `npm --prefix frontend run lint && npm --prefix frontend run format:check`.
3. **Manual Flow Scenarios**:
   - Scenario A: `/login` -> Click Privacy -> Read -> Click `돌아가기` -> Verifies return to `/login`.
   - Scenario B: Scroll to bottom of `/about` -> Click Terms -> Verifies page rendered at scroll top `0`.
   - Scenario C: Authenticated user visits `/login` -> Verifies session banner and "내 보관함으로 이동" button.
   - Scenario D: Authenticated user on `/login` logs in -> Verifies seamless redirection to `/` (Library).
