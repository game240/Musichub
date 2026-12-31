# Refresh Token Session Stability Implementation Plan

## Steps

1. Update `AuthController` so the Refresh Token cookie is available to refresh and logout endpoints.
2. Add a browser-wide refresh lock to `frontend/src/api/client.ts` with Web Locks and a local storage fallback.
3. Extend `AuthControllerTest` to verify the cookie path and max age.
4. Run targeted backend tests and the frontend production build.
5. Review the diff for unrelated changes and report the proposed commit message.

## Acceptance criteria

- Concurrent refresh calls from multiple tabs do not intentionally submit the same rotating token in supported browsers.
- Logout can receive and revoke the Refresh Token cookie.
- Existing access-token refresh and 401 retry behavior remains intact.
- Backend tests and frontend build pass.
