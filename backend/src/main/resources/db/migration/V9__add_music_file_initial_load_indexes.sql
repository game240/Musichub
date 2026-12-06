-- Partial indexes for cold-start recently-played queries and home summary artwork lookups
CREATE INDEX IF NOT EXISTS idx_music_file_user_recent_played
    ON music_file(user_id, last_played_at DESC)
    WHERE status = 'ACTIVE' AND last_played_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_music_file_user_active_artwork_created
    ON music_file(user_id, created_at DESC)
    WHERE status = 'ACTIVE' AND artwork_storage_key IS NOT NULL;
