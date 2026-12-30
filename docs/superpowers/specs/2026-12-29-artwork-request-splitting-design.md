# Artwork Request Splitting Design

## Goal

Allow the music list response to render as soon as database metadata is ready, even when generating Cloudflare R2 presigned artwork URLs is slow.

## Design

- Keep `MusicFileDto` unchanged for single-track and mutation responses that already provide an artwork URL.
- Add a list-specific DTO mapping that preserves `hasArtwork` but does not call the storage presigner.
- Keep the existing `GET /api/music-files/{id}/artwork` endpoint as the deferred artwork query.
- Update `TrackArtwork` to fetch an artwork URL when the list DTO reports `hasArtwork` and its URL is absent.
- Cache artwork URL promises/results in the frontend so repeated renders or views do not duplicate requests.
- Return recent artwork track IDs from the home summary so the vinyl card can use the same deferred artwork query.
- Return recently played track metadata without presigned artwork URLs.

## Error handling

Artwork failures show the existing music-note fallback while the metadata list remains visible.

## Verification

- Backend unit test verifies list DTO mapping does not invoke storage URL generation.
- Run backend tests and the frontend typecheck/build.
