-- Add indexes for user extraction history and active polling queries
CREATE INDEX IF NOT EXISTS idx_extraction_job_user_created
    ON extraction_job(user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_extraction_job_user_active
    ON extraction_job(user_id, status)
    WHERE status IN ('PENDING', 'DOWNLOADING', 'CONVERTING', 'UPLOADING');
