-- Remove extraction_job table, its indexes, and extracted_by_platform column
-- NOTE: Export existing extraction_job data from PROD before deploying this migration.
DROP INDEX IF EXISTS idx_extraction_job_user_active;
DROP INDEX IF EXISTS idx_extraction_job_user_created;
DROP INDEX IF EXISTS idx_extraction_job_status;
DROP TABLE IF EXISTS extraction_job;

ALTER TABLE music_file DROP COLUMN IF EXISTS extracted_by_platform;
