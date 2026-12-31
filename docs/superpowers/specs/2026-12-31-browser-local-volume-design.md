# Browser-Local Player Volume Design

## Context

The player currently reads an initial volume from `localStorage`, then replaces it with the authenticated user's server-side volume. Volume changes are also debounced and sent to `/api/users/me/volume`. This makes the setting account-scoped when authentication completes.

## Decision

The player volume is browser-profile scoped. The value is stored in `localStorage` under the existing `musichub_volume` key so it survives reloads and browser restarts for the same origin. Login, logout, account switching, and token refresh do not change the value.

## Scope

- Keep the existing local volume read and write behavior.
- Remove server volume synchronization from the frontend.
- Remove account-volume initialization from authentication flows.
- Remove the volume field, update endpoint, service logic, and database column from the backend.
- Update the privacy policy so the volume is not described as server-collected user data.

## Runtime behavior

1. The player store loads a value between `0` and `1` from `localStorage` during module initialization.
2. Invalid, unavailable, or missing storage values fall back to `1`.
3. `setVolume` updates the audio engine, Zustand state, and `localStorage`.
4. Authentication events do not call a volume initialization action.
5. Volume changes do not issue network requests.
6. Multiple tabs on the same origin share the stored value on their next initialization. Existing tabs keep their in-memory value until they change it or reload.

## Compatibility and rollout

The frontend and backend changes are intended to ship together. If stale frontend assets must be supported during a rolling deployment, keep the legacy endpoint and column for one compatibility release, then remove them in a follow-up migration.

## Verification

- Confirm volume survives a page reload and browser restart.
- Confirm a new account in the same browser receives the existing browser volume.
- Confirm no `/api/users/me/volume` request is issued.
- Confirm the frontend lint and production build pass.
- Confirm the backend test suite and Flyway migration pass.
