-- Apply once to an existing application database after checking information_schema.
-- This migration is additive: it preserves existing app_user/auth_session rows.
-- Existing legacy sessions have NULL session_id/refresh_token_hash and cannot refresh;
-- new logins create complete JWT/refresh sessions.

ALTER TABLE app_user
    ADD COLUMN status ENUM('ACTIVE','DISABLED') NOT NULL DEFAULT 'ACTIVE';

ALTER TABLE auth_session
    ADD COLUMN session_id VARCHAR(36) NULL,
    ADD COLUMN refresh_token_hash VARCHAR(64) NULL,
    ADD COLUMN last_used_at DATETIME NULL,
    ADD COLUMN revoked_at DATETIME NULL;

CREATE UNIQUE INDEX uk_auth_session_session_id ON auth_session (session_id);
CREATE UNIQUE INDEX uk_auth_session_refresh_token_hash ON auth_session (refresh_token_hash);
