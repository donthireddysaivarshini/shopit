#!/usr/bin/env bash
# Puts a version into service without an interruption:   scripts/ops/release.sh <tag>
# Goes back to the version before:                       scripts/ops/release.sh --back
# The image shopit-app:<tag> has to be on this server. If the new version does not become ready,
# nothing changes for visitors and this command fails.
set -euo pipefail
cd "$(dirname "$0")/../.."
STATE=.release; mkdir -p "$STATE"
exec 9>"$STATE/lock"; flock -n 9 || { echo "Another release is running." >&2; exit 1; }
dc() { docker compose ${COMPOSE_FILES:--f docker-compose.prod.yml} "$@"; }
read_state() { cat "$STATE/$1" 2>/dev/null || true; }

OLD_TAG="$(read_state tag)"; LIVE="$(read_state live)"
if [ "${1:?tag or --back}" = "--back" ]; then
  export SHOPIT_TAG; SHOPIT_TAG="$(read_state previous)"
  [ -n "$SHOPIT_TAG" ] || { echo "There is no earlier version." >&2; exit 1; }
  BACK=1
else
  export SHOPIT_TAG="$1"; BACK=
fi
docker image inspect "shopit-app:$SHOPIT_TAG" >/dev/null || { echo "Image shopit-app:$SHOPIT_TAG is not here." >&2; exit 1; }
NEXT=web-a; [ "$LIVE" = "web-a" ] && NEXT=web-b

dc up -d --no-deps --wait redis
# Migrations only add, so the version in service keeps working. Going back never undoes them.
[ -n "$BACK" ] || dc run --rm --no-deps -T migrate
echo "Starting $SHOPIT_TAG as $NEXT..."
if ! dc up -d --no-deps --force-recreate --wait --wait-timeout 120 "$NEXT"; then
  dc logs --tail 40 "$NEXT" >&2 || true
  dc rm -sf "$NEXT" >/dev/null 2>&1 || true
  echo "The new version did not become ready. ${OLD_TAG:-Nothing} stays in service." >&2
  exit 1
fi
dc up -d --no-deps caddy
if [ -n "$LIVE" ]; then
  sleep 8 # Caddy asks every 3 seconds who is ready
  dc stop "$LIVE"; dc rm -f "$LIVE" >/dev/null
fi
echo "$NEXT" >"$STATE/live"
if [ "$OLD_TAG" != "$SHOPIT_TAG" ]; then echo "$OLD_TAG" >"$STATE/previous"; echo "$SHOPIT_TAG" >"$STATE/tag"; fi
dc up -d --no-deps --force-recreate worker watch
echo "$(date -u +%FT%TZ) $SHOPIT_TAG" >>"$STATE/history"
echo "$SHOPIT_TAG is in service."
