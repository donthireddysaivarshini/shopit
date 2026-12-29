# Shopit — Cross-Machine Project Handover & Continuation Guide

> **Out of date (28 Dec 2026).** This file describes an older plan with other phase numbers, and its
> "complete" marks were not confirmed when the code was checked. Do not use it to decide what is done.

**Last Updated:** 2026-12-22  
**Repository:** `https://github.com/donthireddysaivarshini/shopit.git` (`main`)  
**Current Verified Milestone:** **Phase 9 Complete & Verified** — Next phase to start is **Phase 10** (`Shopper OTP Accounts, Persistent Cart & Wishlist`).

---

## 1. Quick Bootstrap on a Fresh PC

1. Clone the repository:
   ```powershell
   git clone https://github.com/donthireddysaivarshini/shopit.git
   cd shopit
   ```
2. Copy the private `.env` file into the repository root (`package.json` folder). **Do not overwrite `.env` if already present.** Reference `.env.example` for optional keys (`AUTH_GOOGLE_ID`, `INTEGRATION_ENCRYPTION_KEY`, `RAZORPAY_*`, `REDIS_URL`).
3. Install dependencies, generate the Prisma client, and ensure Playwright Chromium is installed:
   ```powershell
   npm install
   npx prisma generate
   npx playwright install chromium
   npx prisma migrate status
   ```
4. Verify local baseline:
   ```powershell
   npm run typecheck
   npm run lint
   npm run dev
   ```
5. Demo credentials already seeded on NeonDB:
   - **Merchant Login (`/login`):** `demo@shopit.app`, password from `SEED_DEMO_PASSWORD`
   - **Demo Store:** `Demo Coffee Co.` (`http://demo.localhost:3000`, `ACTIVE`, `Growth` plan)
   - **Plans Seeded:** `starter`, `growth`, `pro` + SaaS coupon `LAUNCH20`

---

## 2. Current Implementation Status

### Completed & Verified (Phases 0–9)
- **Phase 0:** Codebase & PRD audit (`docs/PROJECT_ARCHITECTURE.md`, `DATABASE_AUDIT.md`, `PRD_GAP_ANALYSIS.md`, `SECURITY_AUDIT.md`, `IMPLEMENTATION_ROADMAP.md`) + 11 detailed architecture specs in `docs/engineering-plan/`.
- **Phases 1–2:** Critical security remediation (strict custom-domain allowlist, `DRAFT` storefront gating, rate limiting, security headers, AES-256-GCM credential cipher in `src/lib/crypto.ts`, `WebhookEventLog`, RBAC + `StoreMember`/`StoreInvite`/`ActivityLog` in `20261221180000_m01_rbac_audit_indexes`).
- **Phase 3:** Auth v2 (`Credentials`, mobile OTP via `OtpChallenge`, optional Google OAuth), session-version revocation (`User.sessionVersion` + Redis cache), password reset tokens, merchant onboarding wizard + GSTIN validation + sample product seeding (`20261222000000_m02_auth_v2_and_onboarding`).
- **Phase 4:** Multi-tenant DAL (`src/lib/dal.ts`: `requireUser`, `requireStorePermission`, `checkPagePermission`), RBAC (`src/lib/rbac.ts`), staff invites, role updates, store switcher.
- **Phase 5:** SaaS Billing (`20261222010000_m03_billing_enums`, `20261222020000_m04_billing_plans_and_invoices`), 14-day Growth trial, monthly/yearly billing, `PlanCoupon` redemption, GST `BillingInvoice` engine, entitlement gating (`src/lib/entitlements.ts`).
- **Phases 6–7:** Catalog v2 (`ProductOption`, `ProductOptionValue`, Cartesian `ProductVariant` matrix, `Collection`, hierarchical `Category`, `SizeChart`, `ProductFaq`, `SlugRedirect`, `CsvImportJob` + export) & concurrency-safe `StockReservation` (`reserveOrDeductStockTx` using PostgreSQL `SELECT ... FOR UPDATE`, `20261222030000_m05_catalog_v2_and_inventory`).
- **Phase 8:** Storefront Customizer v2 (draft/publish preview, `ThemeSection` homepage builder, announcement bar, 503 maintenance mode w/ member bypass), `MenuItem` header/footer nav, CMS `Page` routes, `ContactSubmission` inbox, verified-buyer & moderation-ready `Review` updates (`20261222040000_m06_storefront_content_and_pages`).
- **Phase 9:** Multi-domain `Domain` table + backfill (`20261222050000_m07_domains_table`), `normalizeCustomHostname` & DNS diagnostics (`src/lib/domains.ts`), Caddy On-Demand TLS `/api/internal/domain-allowed`, Redis 60s host cache (`src/lib/store-resolution.ts`), Settings multi-domain UI (`src/components/dashboard/domain-form.tsx`).

### Applied Database Migrations on NeonDB (`prisma/migrations/`)
1. Legacy baseline (`20260718..._init` through `20260718144507_discounts_fulfillment`)
2. `20261221180000_m01_rbac_audit_indexes`
3. `20261222000000_m02_auth_v2_and_onboarding`
4. `20261222010000_m03_billing_enums`
5. `20261222020000_m04_billing_plans_and_invoices`
6. `20261222030000_m05_catalog_v2_and_inventory`
7. `20261222040000_m06_storefront_content_and_pages`
8. `20261222050000_m07_domains_table`

*(Repository `prisma/schema.prisma` is 100% synced with `M07`. Zero unapplied migrations or uncommitted changes exist.)*

---

## 3. Critical Environment & Engineering Rules

1. **NeonDB + Prisma 7 Migrations (Windows):**
   - `prisma migrate dev` hangs against NeonDB `-pooler` URLs.
   - Always follow this exact sequence:
     1. Edit `prisma/schema.prisma`.
     2. Generate SQL diff:
        `npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script`
     3. Save clean UTF-8 (no BOM) SQL into `prisma/migrations/<YYYYMMDDHHMMSS>_<name>/migration.sql` (append safe idempotent backfill SQL when needed).
     4. Run `npx prisma migrate deploy` and `npx prisma generate`.
   - Never modify an already-applied migration.
2. **PostgreSQL Enum Rule:**
   - `ALTER TYPE "<Enum>" ADD VALUE` **cannot** share a migration transaction with DML referencing the new enum value. Always split enum additions into a standalone migration (`M0xa_*`), run `prisma migrate deploy`, and then apply the table/backfill migration (`M0xb_*`).
3. **Transaction Deadlock Prevention:**
   - In `checkoutAction` / stock reservation flows, always run `reserveOrDeductStockTx` (`SELECT ... FOR UPDATE`) **before** inserting `Order` / `OrderItem` / `StockReservation` rows (prevents PostgreSQL `40P01` lock-upgrade deadlocks), and use `{ maxWait: 15_000, timeout: 30_000 }` for remote NeonDB latency.
4. **Windows Production Build & Dev Server:**
   - Run production builds with `npx next build --webpack` (Turbopack hits Windows symlink issues on OneDrive paths), then remove `.next` before running `npm run dev` or Playwright E2E tests.
   - Keep `prefetch={false}` on `StoreNav` links so Next.js dev server + NeonDB pooler are not flooded during dashboard navigation.
5. **Redis Fallback:**
   - Local development runs without Redis unless `REDIS_URL` is configured (`src/lib/redis.ts` returns `null` when `NODE_ENV !== "production"` and `REDIS_URL` is empty; rate limiting, session-version caching, and domain caching fall back gracefully to in-memory / DB).

---

## 4. Exact Next Phases to Execute (Phases 10–12 Immediate Queue)

Follow the phase plans in `docs/engineering-plan/08_IMPLEMENTATION_ROADMAP.md` and `docs/engineering-plan/05_DATABASE_MIGRATION_PLAN.md`:

### Phase 10 — Shopper OTP Accounts, Persistent Cart & Wishlist (`SHO-01`..`03`, `SEC-06`)
- **Migration `M08`:** `Customer` (`@@unique([storeId, phone])`), `CustomerAddress`, `Cart`, `CartItem` (`@@unique([cartId, lineKey])`), `WishlistItem` (`@@unique([storeId, customerId, productId])`), `Order.customerId` (`SetNull`), plus `Store.freeShippingThresholdInPaise` (`99900`) and `Store.flatShippingInPaise` (`0`). Backfill `Customer` from distinct `(storeId, customerPhone)` in `"Order"` and link `Order.customerId`.
- **Shopper Auth (`src/lib/shopper-auth.ts`):** Store-isolated signed HMAC cookie `shopit_shopper_<storeId>` (`aud === storeId`, `sub === customerId`, `timingSafeEqual`). Reject cross-store tokens (`SEC-06`). Reuse `issueOtpChallenge`/`verifyOtpChallenge` with `OtpPurpose.SHOPPER_LOGIN` (`src/lib/otp.ts`).
- **Cart & Wishlist Merge:** Sync `Cart`/`WishlistItem` to DB when authenticated, merge guest cookie items cleanly into DB on OTP login, link `Order.customerId` on checkout, add `/storefront/[subdomain]/account` (profile, saved addresses, order history) + free-shipping progress bar and coupon preview on `/cart`.
- **Tests:** Cross-store session rejection (`SEC-06`), guest-to-login merge integration tests, Playwright shopper OTP + address checkout E2E.

### Phase 11 — Integrations Hub (BYO Keys) & Multi-Gateway Payments + COD (`INT-01..08`, `PAY-01..05`, `SHO-04..07`)
- **Migration `M09`:** `MerchantIntegration` (AES-256-GCM `credentialsEnc` using `src/lib/crypto.ts`), expanded `Payment` (`storeId`, `provider`, `providerOrderId`, `providerPaymentId`, `verifiedAt` + backfill from `Order`), `Refund` model.
- **Unified `PaymentProvider` Adapters (`src/lib/payments/`):** `Razorpay`, `PhonePe v2 OAuth`, `Cashfree PG v3`, `COD` (fee + min/max order rules + optional `COD_CONFIRM` OTP), `MockPaymentProvider` (non-prod only). Preserve existing PhonePe MVP tests passing.
- **UI & Webhooks:** Dashboard **Integrations** hub (`/dashboard/stores/[storeId]/integrations` gated by `INTEGRATIONS_READ`/`INTEGRATIONS_WRITE`), masked keys (`••••1234`), Test Connection, unified webhook `/api/webhooks/payments/[provider]/[storeId]` with raw-body signature verification, amount checks, and `WebhookEventLog` idempotency, one-page `/checkout` method selector, live status polling on confirmation page, and `processOrderRefundAction`.

### Phase 12 — Orders v2, Fulfilment Lifecycle & Manual Orders (`ORD-01`, `ORD-02`, `ORD-06`, `ORD-07`, `ORD-11`, `SHO-08`)
- **Split Migrations (`M10a` enums, then `M10b` columns/tables):** Expand `OrderStatus` (`CONFIRMED`, `READY_TO_SHIP`, `SHIPPED`, `DELIVERED`, `RETURN_REQUESTED`, `RETURNED`, `REFUNDED`), add `OrderEvent` audit timeline + `Order` payment/fulfilment metadata (`paymentMethod`, `paymentStatus`, `source`, `shippingInPaise`, `codFeeInPaise`, `trackingNumber`, `courierName`, `notes`).
- **Features:** Paginated/searchable `/dashboard/stores/[storeId]/orders`, `/orders/[orderId]` detail + state-machine transitions + cancel/restock + refund trigger, `/orders/new` manual phone/WhatsApp order creation, formula-safe CSV export (`/api/stores/[storeId]/orders/export`), and unauthenticated `/storefront/[subdomain]/track` (order number + phone verification).

### Subsequent Phases (13–20)
- **Phase 13:** Shipping providers (`Delhivery`, `Shiprocket`, `Self-ship`), pincode serviceability, bulk shipping/labels, returns (`ReturnRequest`) & COD remittance.
- **Phase 14:** GST invoicing engine, FY `InvoiceSequence`, Tax Invoice/Credit Note PDFs, GSTR-1 CSV export.
- **Phase 15–17:** Discounts v2, SEO/feeds/abandoned cart (**15**); Email/SMS/WhatsApp notification engine (**16**); Analytics v2 & CRM (**17**).
- **Phase 18–20:** Super-admin panel `admin.shopit.*` (**18**); Performance/a11y/security sweep (**19**); VPS + Caddy deployment, monitoring, backups & beta launch (**20**).

---

## 5. Deferred Manual Testing Reminder (User Action Item)

Before public launch (or once UI review begins), manually test these flows in browser (`demo@shopit.app`, password from `SEED_DEMO_PASSWORD` + a freshly registered merchant + a staff member + an incognito shopper):
1. Merchant signup, email/mobile OTP login, onboarding wizard & GSTIN entry.
2. Staff invitation, accept invite, verify restricted staff role permissions & member revocation.
3. Plan upgrade/coupon (`LAUNCH20`) & GST billing invoice generation.
4. Product creation with options/variants matrix, CSV import/export & concurrent low-stock checkout.
5. Storefront Customizer v2 live preview/publish, CMS pages, menus, contact inquiry inbox & verified reviews.
6. Custom domains TXT/CNAME instructions UI & `/storefront/demo` responsiveness.
