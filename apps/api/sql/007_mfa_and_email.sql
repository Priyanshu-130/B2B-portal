-- =============================================================================
-- 007_mfa_and_email.sql
-- Adds TOTP Multi-Factor Authentication columns to users for privileged accounts
-- (SUPER_ADMIN, DISTRIBUTOR, DISTRIBUTOR_STAFF, DEALER).
-- =============================================================================

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS mfa_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS mfa_secret TEXT,
  ADD COLUMN IF NOT EXISTS mfa_enabled_at TIMESTAMPTZ;
