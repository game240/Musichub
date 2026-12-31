# Refresh Token Session Stability Design

## Context

The frontend keeps the access token in memory and uses a rotating Refresh Token cookie to restore and extend authentication. Refresh coordination currently only deduplicates requests inside one browser tab. Multiple tabs can therefore submit the same rotating Refresh Token at the same time. The backend treats a reused token as a suspected theft and revokes all Refresh Tokens for that user.

The Refresh Token cookie is also scoped to `/api/auth/refresh`, so the logout endpoint cannot receive it and revoke the active database token.

## Goals

- Serialize Refresh Token requests across tabs in the same browser profile.
- Preserve the existing single-flight behavior inside one tab.
- Keep token values out of cross-tab messages and logs.
- Allow the logout endpoint to receive the Refresh Token cookie.
- Keep the current session during temporary refresh network or server failures.
- Refresh the authenticated user snapshot when the app returns to the foreground or enters another authenticated screen.
- Preserve the existing server-side reuse detection policy.

## Design

### Cross-tab refresh lock

The frontend will wrap the existing refresh request in a browser-wide lock named `musichub-auth-refresh`.

- Use the Web Locks API when available.
- Use a short-lived `localStorage` lease as a fallback.
- Keep the existing in-memory promise so concurrent requests in one tab share one request.
- Release the lock in a `finally` block.
- Do not broadcast access or Refresh Token values.

When a tab waits for the lock, its request is sent after the previous tab has completed and the browser has applied the new `Set-Cookie` response. This prevents two tabs from submitting the same rotated token.

### Refresh failure classification

The refresh endpoint will return `401 Unauthorized` for an absent, expired, revoked, or otherwise invalid Refresh Token. The frontend will clear the session only for that response. Network failures, timeouts, and server errors will leave the current session state available for a later retry.

### Foreground and screen-entry refresh

The app will call `checkAuthSession({ forceRefresh: true })` when an authenticated tab becomes visible or focused, and when navigation enters another authenticated screen. Foreground calls will be throttled for one minute to avoid rotating the token on repeated focus events. The existing in-flight request sharing and cross-tab lock will continue to deduplicate concurrent refreshes.

### Cookie scope

Change the Refresh Token cookie path from `/api/auth/refresh` to `/api/auth`. The cookie remains `HttpOnly`, `Secure` in production, `SameSite=Strict`, and has the existing seven-day max age.

## Non-goals

- Change token lifetimes.
- Change reuse detection or session revocation semantics on the backend.
- Share access token values between tabs.

## Verification

- Run the Refresh Token backend tests.
- Run the frontend production build.
- Add controller assertions for the cookie path and max age.
