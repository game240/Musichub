# Split music list and artwork requests

## Steps

1. Add a list-specific `MusicFileDto` mapping that omits presigned artwork URL generation.
2. Use that mapping for paginated and full music-list endpoints.
3. Add a shared frontend artwork URL cache and let `TrackArtwork` load deferred URLs asynchronously.
4. Apply the same deferred artwork lookup to recently played tracks and the home vinyl card.
5. Add backend coverage for the no-presigning mappings.
6. Run backend tests, frontend lint, and frontend build.
