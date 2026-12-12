-- Enforce case-insensitive uniqueness on users.email
--
-- IMPORTANT (PROD Pre-check):
-- Run the following query on PROD before applying this migration to confirm
-- there are no duplicate emails (ignoring case/whitespace):
--
--   SELECT LOWER(TRIM(email)) AS normalized_email, COUNT(*), ARRAY_AGG(id ORDER BY id) AS user_ids
--   FROM users
--   GROUP BY LOWER(TRIM(email))
--   HAVING COUNT(*) > 1;

UPDATE users
SET email = LOWER(TRIM(email))
WHERE email <> LOWER(TRIM(email));

DROP INDEX IF EXISTS idx_users_email;

ALTER TABLE users
    ADD CONSTRAINT uq_users_email UNIQUE (email);

CREATE UNIQUE INDEX uq_users_email_lower
    ON users (LOWER(email));
