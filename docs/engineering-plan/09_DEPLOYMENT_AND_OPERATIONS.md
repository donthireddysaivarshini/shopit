# 09 — Deployment, Infrastructure & Operations Plan

**Target Environment:** Single Linux VPS (Ubuntu 24.04 LTS, 8 vCPU, 16 GB RAM, 160 GB NVMe, India region — Mumbai/Bangalore) + Backblaze B2 (media + backups) + Cloudflare DNS/CDN + Amazon SES (transactional email).

---

## 1. Production Topology

```mermaid
flowchart LR
    Internet["HTTPS Traffic<br/>shopit.in | admin.shopit.in<br/>*.shopit.in | custombrand.com"] --> Caddy["Caddy 2 (Ports 80/443)<br/>Wildcard Cert (DNS-01)<br/>On-Demand TLS (ask endpoint)"]
    Caddy --> Next["Next.js 16 Server (PM2 Cluster / systemd)<br/>127.0.0.1:3000"]
    Next --> PG["PostgreSQL 16 (127.0.0.1:5432)<br/>Max connections + WAL archiving"]
    Next --> Redis["Redis 7 (127.0.0.1:6379)<br/>AOF persistence + LRU cache"]
    Worker["BullMQ Worker Process (systemd)<br/>Concurrency capped"] --> PG & Redis
    Next & Worker --> B2["Backblaze B2 + Cloudflare CDN"]
    Next & Worker --> SES["Amazon SES / BYO Gateways"]
    PG -->|"Nightly encrypted pg_dump + WAL"| B2
```

---

## 2. Caddy Reverse Proxy & On-Demand TLS

- **`*.shopit.in` & Root Domain:** Wildcard certificate obtained via **DNS-01 challenge** (Cloudflare DNS plugin for Caddy) so wildcard subdomains never hit Let's Encrypt rate limits.
- **Custom Merchant Domains:** Catch-all `https://` block with `on_demand`:
  - Caddy queries `http://127.0.0.1:3000/api/internal/domain-allowed?domain={host}` with a shared header `X-Internal-Token: <CADDY_ASK_SECRET>`.
  - Endpoint returns `200` **only** if `Domain.status === "VERIFIED"` and `Store.status === "ACTIVE"`, cached in Redis for 60s and rate-limited.
  - Configure Caddy `on_demand_tls` rate limits (`interval 2m`, `burst 10`) as defense-in-depth against ACME quota exhaustion.

---

## 3. Process Management & Zero-Downtime Deploys

- **Process Supervision:** `systemd` services (or PM2 ecosystem) for:
  1. `shopit-web.service` (`next start`, zero-downtime graceful reload or blue-green port switch on `3000`/`3001` behind Caddy).
  2. `shopit-worker.service` (`node dist/workers/index.js` — drains active BullMQ jobs gracefully on `SIGTERM` before restart).
- **CI/CD Pipeline (GitHub Actions):**
  1. **PR Gate:** `eslint`, `tsc --noEmit`, `prisma validate`, Vitest (unit + integration against service containers), Playwright E2E + `axe-core` accessibility.
  2. **Staging Deploy (`main` merge):** Build artifact, run `prisma migrate deploy` against staging DB, reload staging web + worker, run smoke tests against `/api/health`.
  3. **Production Deploy (manual approval / release tag):** Pre-deploy `pg_dump` snapshot -> `prisma migrate deploy` -> deploy new build -> reload web & worker -> verify `/api/health`.

---

## 4. Environment & Secrets Management

- Store `.env.production` with `0600` permissions owned by the dedicated `shopit` non-root OS user (never committed to Git).
- **Required Production Secrets (Startup Fails Fast if Missing):**
  - `DATABASE_URL`, `REDIS_URL`
  - `AUTH_SECRET` (32+ random bytes), `SHOPPER_AUTH_SECRET`, `ADMIN_AUTH_SECRET` (distinct signing keys!)
  - `INTEGRATION_ENCRYPTION_KEY` (32-byte base64 AES-256-GCM key, plus `INTEGRATION_ENCRYPTION_KEY_V2` slot for rotation)
  - `CADDY_ASK_SECRET`
  - `RAZORPAY_BILLING_KEY_ID`, `RAZORPAY_BILLING_KEY_SECRET`, `RAZORPAY_BILLING_WEBHOOK_SECRET`
  - `B2_ENDPOINT`, `B2_BUCKET`, `B2_ACCESS_KEY_ID`, `B2_SECRET_ACCESS_KEY`, `CDN_BASE_URL`
  - `SES_SMTP_HOST`, `SES_SMTP_USER`, `SES_SMTP_PASS`
  - `SENTRY_DSN`
- **Hard Guard:** Explicitly assert `NODE_ENV === "production"` rejects `PHONEPE_ENV=mock` or any dev mock flags at server boot.

---

## 5. Monitoring, Logging & Alerting

- **Structured Logging (`pino`):** JSON logs with `{ requestId, storeId, userId, durationMs, status }` — **strictly redact** `password`, `token`, `authorization`, `x-razorpay-signature`, and credential fields.
- **Error Tracking:** Sentry (`@sentry/nextjs`) on web + worker with source maps uploaded in CI.
- **Health Endpoint (`/api/health`):** Checks PostgreSQL `SELECT 1`, Redis `PING`, and worker heartbeat key in Redis (`200` if healthy, `503` if degraded).
- **External Uptime Monitor:** BetterStack / UptimeRobot polling `https://shopit.in/api/health` every 60s + alerting via WhatsApp/Slack/email.
- **Queue & Webhook Observability:** BullMQ failure alerts (> 5 failed jobs in 5m) + Super-Admin `ADM-11` retry dashboard.

---

## 6. Backups & Disaster Recovery (DR)

- **PostgreSQL Backups:**
  - Nightly `pg_dump -Fc` encrypted with `age` or `gpg` (asymmetric public key so server compromise cannot decrypt old backups) uploaded to Backblaze B2 (`shopit-backups` bucket with Object Lock / 30-day retention).
  - Continuous WAL archiving (`archive_command` / `pgBackRest` or `wal-g` to B2) for Point-in-Time Recovery (PITR).
- **Media Backups:** Backblaze B2 bucket versioning enabled (`30-day` noncurrent version retention).
- **Monthly Restore Drill:** Automated or scheduled monthly restore onto an isolated test VPS/container verifying table counts (`Store`, `Order`, `Invoice`, `Subscription`) and app boot.
- **Targets:** RPO ≤ 15 minutes (via WAL archiving); RTO ≤ 2 hours on fresh VPS provisioning via Ansible/cloud-init script.

---

## 7. Production Go-Live Checklist

- [ ] Mock payment pages/actions unreachable (`404`) in production build.
- [ ] All security headers (`HSTS`, `CSP`, `X-Content-Type-Options`) verified via `curl -I`.
- [ ] Wildcard TLS (`*.shopit.in`) + Caddy on-demand TLS verified with `ask` rejection test.
- [ ] Nightly encrypted backup + test restore verified before first paying merchant.
- [ ] Sentry alerting, `/api/health`, and BullMQ systemd auto-restart tested.
- [ ] Legal pages (`/terms`, `/privacy`, `/refund-policy`) and DPDP consent checkboxes live.
