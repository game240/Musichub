# Refresh Token Session Stability Implementation Plan

## Steps

1. Update `AuthController` so the Refresh Token cookie is available to refresh and logout endpoints.
2. Add a browser-wide refresh lock to `frontend/src/api/client.ts` with Web Locks and a local storage fallback.
3. Return `401 Unauthorized` for invalid Refresh Tokens and preserve the session during transient refresh failures.
4. Refresh the authenticated session on foreground return and authenticated screen entry with a one-minute throttle.
5. Extend `AuthControllerTest` to verify the cookie path, max age, and invalid-token status.
6. Run targeted backend tests and the frontend production build.
7. Review the diff for unrelated changes and report the proposed commit message.

## Acceptance criteria

- Concurrent refresh calls from multiple tabs do not intentionally submit the same rotating token in supported browsers.
- Logout can receive and revoke the Refresh Token cookie.
- Existing access-token refresh and 401 retry behavior remains intact.
- Backend tests and frontend build pass.
