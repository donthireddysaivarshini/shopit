#!/usr/bin/env bash
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-/var/backups/shopit}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"

mkdir -p "$BACKUP_DIR"

if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "DATABASE_URL must be set" >&2
  exit 1
fi

pg_dump -Fc "$DATABASE_URL" -f "$BACKUP_DIR/shopit_${TIMESTAMP}.dump"
find "$BACKUP_DIR" -name "shopit_*.dump" -mtime "+${RETENTION_DAYS}" -delete
echo "Backup written to $BACKUP_DIR/shopit_${TIMESTAMP}.dump"
