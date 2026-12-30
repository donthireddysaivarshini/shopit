#!/usr/bin/env bash
# Puts a backup into an EMPTY database and says how long it took. It never writes over data.
#   restore.sh <file.dump.gpg> <url of the empty database>
set -euo pipefail
FILE="${1:?file}"; TARGET="${2:?url of an empty database}"
: "${BACKUP_PASSPHRASE:?}"
export GNUPGHOME; GNUPGHOME="$(mktemp -d)"
trap 'rm -rf "$GNUPGHOME"' EXIT
START=$(date +%s)
TABLES=$(psql "$TARGET" -Atc "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public'")
[ "$TABLES" = "0" ] || { echo "The target has $TABLES tables. Restore only into an empty database." >&2; exit 1; }
gpg --batch --quiet --pinentry-mode loopback --passphrase-fd 3 --decrypt "$FILE" 3<<<"$BACKUP_PASSPHRASE" | pg_restore --no-owner --no-privileges --exit-on-error -d "$TARGET"
psql "$TARGET" -At -F ' ' <<'SQL'
SELECT 'stores', count(*) FROM "Store" UNION ALL SELECT 'products', count(*) FROM "Product" UNION ALL SELECT 'orders', count(*) FROM "Order"
UNION ALL SELECT 'payments', count(*) FROM "Payment" UNION ALL SELECT 'migrations', count(*) FROM "_prisma_migrations" WHERE finished_at IS NOT NULL;
SQL
echo "Restored in $(( $(date +%s) - START )) seconds."
