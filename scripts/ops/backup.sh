#!/usr/bin/env bash
# Makes one encrypted copy of the database, checks that it can be read, and sends it away.
# Settings: DATABASE_URL, BACKUP_PASSPHRASE, BACKUP_REMOTE (an rclone target, for example "offsite:shopit-backups").
set -euo pipefail
: "${DATABASE_URL:?}" "${BACKUP_PASSPHRASE:?A backup without a passphrase is not made}"
DIR="${BACKUP_DIR:-/backups}"
NOW="$(date -u +%Y%m%dT%H%M%SZ)"
FILE="$DIR/daily/shopit_$NOW.dump.gpg"
mkdir -p "$DIR/daily" "$DIR/monthly"
# Words that only Prisma understands.
URL="$(printf '%s' "$DATABASE_URL" | sed -E 's/([?&])(schema|pgbouncer|connection_limit|pool_timeout)=[^&]*/\1/g; s/[?&]+$//; s/\?&+/?/; s/&&+/\&/g')"
export GNUPGHOME; GNUPGHOME="$(mktemp -d)"
trap 'rm -rf "$GNUPGHOME" "$FILE.part"' EXIT

pg_dump -Fc --no-owner --no-privileges "$URL" | gpg --batch --yes --quiet --pinentry-mode loopback --passphrase-fd 3 --symmetric --cipher-algo AES256 -o "$FILE.part" 3<<<"$BACKUP_PASSPHRASE"
# A file that cannot be opened again is not a backup. It is read to its end: stopping early would also make gpg fail.
gpg --batch --quiet --pinentry-mode loopback --passphrase-fd 3 --decrypt "$FILE.part" 3<<<"$BACKUP_PASSPHRASE" | pg_restore -f - | grep -c '^COPY public."Order" ' >/dev/null
mv "$FILE.part" "$FILE"
[ "$(date -u +%d)" = "01" ] && cp "$FILE" "$DIR/monthly/"
if [ -n "${BACKUP_REMOTE:-}" ]; then
  rclone copy "$DIR/daily" "$BACKUP_REMOTE/daily" --max-age 26h
  rclone copy "$DIR/monthly" "$BACKUP_REMOTE/monthly" --max-age 26h
  rclone delete "$BACKUP_REMOTE/daily" --min-age 30d
  rclone delete "$BACKUP_REMOTE/monthly" --min-age 370d
else
  echo "WARNING: BACKUP_REMOTE is empty. This copy is on the same server as nothing it could save you from." >&2
fi
find "$DIR/daily" -name 'shopit_*.dump.gpg' -mtime +7 -delete
find "$DIR/monthly" -name 'shopit_*.dump.gpg' -mtime +60 -delete
[ -n "${REDIS_URL:-}" ] && redis-cli -u "$REDIS_URL" --no-auth-warning SET shopit:backup:last "$(date +%s)000" >/dev/null
echo "Backup made: $FILE ($(du -h "$FILE" | cut -f1))"
