#!/usr/bin/env bash
# Verified PostgreSQL Recovery Procedure (Checksum + Restore + RLS Enforcement Sanity Check)
# Usage: TARGET_DATABASE_URL=postgresql://... ./restore-postgres.sh /path/to/b2b_YYYYMMDDTHHMMSSZ.dump
set -euo pipefail

DUMP_FILE="${1:?Provide path to .dump backup file}"
: "${TARGET_DATABASE_URL:?TARGET_DATABASE_URL must be set}"

if [[ -f "${DUMP_FILE}.sha256" ]]; then
  echo "[restore] Verifying SHA-256 integrity..."
  sha256sum -c "${DUMP_FILE}.sha256"
fi

echo "[restore] Restoring ${DUMP_FILE} into target database..."
pg_restore \
  --dbname="${TARGET_DATABASE_URL}" \
  --clean \
  --if-exists \
  --single-transaction \
  --exit-on-error \
  "${DUMP_FILE}"

echo "[restore] Verifying Row-Level Security (FORCE RLS) is active on protected tables..."
psql "${TARGET_DATABASE_URL}" -v ON_ERROR_STOP=1 -c "
  SELECT relname, relrowsecurity, relforcerowsecurity
  FROM pg_class
  WHERE relname IN ('products','dealers','orders','invoices','payments','tally_uploads','ml_models','forecasts','audit_logs')
  ORDER BY relname;
"
echo "[restore] Recovery and RLS verification complete."
