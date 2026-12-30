# Shopit — Production Launch Checklist (Phase 20)

1. **Environment & Secrets**
   - `DATABASE_URL` (PostgreSQL 16+ with SSL)
   - `NEXTAUTH_SECRET` & `ADMIN_AUTH_SECRET` (32+ byte random secrets)
   - `INTEGRATION_ENCRYPTION_KEY` (32-byte hex or base64 for AES-256-GCM BYO keys)
   - `REDIS_URL` (required in production for BullMQ workers, rate limits, session revocation, domain cache)
   - `NEXT_PUBLIC_ROOT_DOMAIN` (e.g., `shopit.in`)
   - `STORE_ROOT_DOMAIN`, `SHOPPER_AUTH_SECRET`, `ACME_EMAIL` (the app refuses to start and names what is missing)
   - DNS for the root domain, `www`, `app`, `admin`, `api` and `*.<STORE_ROOT_DOMAIN>` pointing at the server
   - Leave `CADDY_ASK_SECRET` empty with the `Caddyfile` in this repository
2. **Database Migrations**
   - Run `npx prisma migrate deploy` and `npx prisma generate`.
   - After the first deploy with migration `c0_schema_agreement`, run `npm run stores:sync-hostnames` (shows what it would change), then again with `-- --apply`.
   - Confirm `/api/health` returns `200 OK` with PostgreSQL and Redis healthy.
3. **Releases**
   - `scripts/ops/release.sh <tag>` starts everything, migrations included, and replaces a version without an interruption. The exact commands are in `docs/RUNBOOKS.md`.
   - Set `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` once and keep it.
4. **Backups & Monitoring**
   - Start the `backup` service, set `BACKUP_PASSPHRASE` and `BACKUP_REMOTE` (another provider), and do the restore of `docs/RUNBOOKS.md` once before the first real order.
   - Set `ALERT_EMAIL` and `WATCH_PING_URL`.
