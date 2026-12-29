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
3. **Production Build & Process Topology**
   - Build via `npm run build` (or `npx next build --webpack` on Windows).
   - Start web (`npm run start`), BullMQ worker (`npm run worker`), Redis, and Caddy (`Caddyfile`); `docker compose -f docker-compose.prod.yml up -d --build` does all of it, migrations included.
4. **Backups & Monitoring**
   - Schedule `scripts/backup-postgres.sh` nightly via cron and verify restore drill.
   - Configure error tracking and uptime alerts on `/api/health`.
