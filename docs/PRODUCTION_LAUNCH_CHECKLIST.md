# Shopit — Production Launch Checklist (Phase 20)

1. **Environment & Secrets**
   - `DATABASE_URL` (PostgreSQL 16+ with SSL)
   - `NEXTAUTH_SECRET` & `ADMIN_AUTH_SECRET` (32+ byte random secrets)
   - `INTEGRATION_ENCRYPTION_KEY` (32-byte hex or base64 for AES-256-GCM BYO keys)
   - `REDIS_URL` (required in production for BullMQ workers, rate limits, session revocation, domain cache)
   - `NEXT_PUBLIC_ROOT_DOMAIN` (e.g., `shopit.in`)
   - `CADDY_ASK_SECRET` matching `Caddyfile` On-Demand TLS `/api/internal/domain-allowed`
2. **Database Migrations**
   - Run `npx prisma migrate deploy` and `npx prisma generate`.
   - Confirm `/api/health` returns `200 OK` with PostgreSQL and Redis healthy.
3. **Production Build & Process Topology**
   - Build via `npm run build` (or `npx next build --webpack` on Windows).
   - Start web (`npm run start`), BullMQ worker (`npm run worker`), Redis, and Caddy (`Caddyfile.example`).
4. **Backups & Monitoring**
   - Schedule `scripts/backup-postgres.sh` nightly via cron and verify restore drill.
   - Configure error tracking and uptime alerts on `/api/health`.
