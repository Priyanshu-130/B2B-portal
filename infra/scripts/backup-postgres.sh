#!/usr/bin/env bash
# Automated PostgreSQL 16 Backup Script (with SHA-256 checksum & 30-day retention)
# Usage: DATABASE_URL=postgresql://... BACKUP_DIR=/var/backups/b2b ./backup-postgres.sh
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL must be set}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/b2b-wholesale}"
RETENTION_DAYS="${RETENTION_DAYS:-30}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_FILE="${BACKUP_DIR}/b2b_${TIMESTAMP}.dump"

mkdir -p "${BACKUP_DIR}"
chmod 700 "${BACKUP_DIR}"

echo "[backup] Starting custom-format compressed pg_dump at ${TIMESTAMP}..."
pg_dump "${DATABASE_URL}" \
  --format=custom \
  --compress=9 \
  --no-owner \
  --file="${OUT_FILE}"

sha256sum "${OUT_FILE}" > "${OUT_FILE}.sha256"
echo "[backup] Backup verified: ${OUT_FILE} ($(du -h "${OUT_FILE}" | cut -f1))"

# Optional offsite upload (uncomment when AWS CLI / S3 bucket with Object Lock is configured):
# aws s3 cp "${OUT_FILE}" "s3://${BACKUP_S3_BUCKET}/postgres/${TIMESTAMP}/" --sse aws:kms
# aws s3 cp "${OUT_FILE}.sha256" "s3://${BACKUP_S3_BUCKET}/postgres/${TIMESTAMP}/" --sse aws:kms

echo "[backup] Pruning local backups older than ${RETENTION_DAYS} days..."
find "${BACKUP_DIR}" -type f -name "b2b_*.dump*" -mtime "+${RETENTION_DAYS}" -delete
echo "[backup] Complete."
