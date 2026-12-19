-- Materialize Korean-priority sort keys and add a partial composite index for active library listing
ALTER TABLE music_file
    ADD COLUMN sort_bucket SMALLINT NOT NULL DEFAULT 4,
    ADD COLUMN sort_key VARCHAR(500) NOT NULL DEFAULT '';

UPDATE music_file
SET sort_bucket = CASE
        WHEN TRIM(COALESCE(title, file_name)) ~ '^[가-힣ㄱ-ㅎ]' THEN 1
        WHEN TRIM(COALESCE(title, file_name)) ~* '^[a-z]' THEN 2
        WHEN TRIM(COALESCE(title, file_name)) ~ '^[0-9]' THEN 3
        ELSE 4
    END,
    sort_key = LEFT(LOWER(TRIM(COALESCE(title, file_name))), 500);

CREATE INDEX IF NOT EXISTS idx_music_file_user_korean_sort
    ON music_file(user_id, sort_bucket ASC, sort_key ASC, id ASC)
    WHERE status = 'ACTIVE';
