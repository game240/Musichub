# Browser-Local Player Volume Implementation Plan

## 1. Document the behavior

- Add the browser-local volume design specification.
- Keep `localStorage` as the persistence mechanism because the setting must survive browser restarts.

## 2. Remove server synchronization from the frontend

- Update `frontend/src/stores/player/playbackSync.ts` to remove the volume debounce timer, user API import, and server sync helper.
- Keep the existing `musichub_volume` local storage key and validation.
- Update `frontend/src/stores/playerStore.ts` so `setVolume` only updates the audio engine, store state, and local storage.
- Remove `initVolumeFromUser` from the player state contract and implementation.
- Remove volume initialization calls from `frontend/src/stores/authStore.ts`.
- Remove `volume` from `frontend/src/types/auth.ts` and remove the volume endpoint from `frontend/src/api/userApi.ts`.

## 3. Remove account volume persistence from the backend

- Remove the volume field from the authenticated user DTO and `User` entity.
- Remove the user volume controller endpoint and service method.
- Add a Flyway migration that drops `chk_users_volume` and `users.volume`.
- Remove volume-specific user service tests.

## 4. Update user-facing policy text

- Remove the player volume setting from the server-collected data list in the privacy policy.

## 5. Verify the change

- Run `pnpm lint`, `pnpm build`, and the relevant Prettier check in `frontend`.
- Run `./gradlew test` in `backend`.
- Inspect the compiled source references to ensure no authentication path initializes volume and no volume update request remains.
- Manually verify persistence across reloads and browser restarts.

## 6. Proposed commit

`refactor: store player volume per browser`
