# 08 — Phase-by-Phase Implementation Roadmap

> **Workflow Rule (Section 13):** Each phase below is implemented **one at a time** after inspecting relevant files, explaining changes, implementing only the approved scope, running lint + `tsc --noEmit` + `prisma validate` + unit + integration + E2E + security + regression checks, and obtaining user approval before advancing.

---

## Phase Sequence Overview & Dependency Graph

The 20-phase sequence below preserves the logical modularity requested in Section 12 while placing **Testing Harness + Critical Security Fixes** immediately before DB expansions, and grouping tightly coupled flows cleanly so each phase ships an independently testable increment:

| Phase | Title | Complexity | Key Dependencies |
|---|---|---|---|
| **0** | Research, Architecture & Baseline Audit *(Complete)* | — | — |
| **1** | Test Harness Setup & Critical Security Hotfixes | Medium | Phase 0 |
| **2** | Infrastructure Foundation (Redis, BullMQ, Crypto, Storage, UI Shell) | High | Phase 1 |
| **3** | Multi-Tenant Architecture, `StoreMember` RBAC & Activity Log | High | Phase 1, 2 |
| **4** | Auth v2, Marketing Site & Merchant Onboarding Wizard | High | Phase 2, 3 |
| **5** | SaaS Subscription Billing (Razorpay) & Plan Entitlements | High | Phase 2, 3 |
| **6** | Product Catalog v2, Media Pipeline & 3-Option Variant Matrix | High | Phase 2, 3, 5 |
| **7** | Inventory Management & Checkout Stock Reservations | Medium | Phase 6 |
| **8** | Storefront Refactor, Theme Customiser v2 & Content Blocks | High | Phase 3, 6 |
| **9** | Custom Domains, Caddy On-Demand TLS & Redis Host Cache | Medium-High | Phase 2, 3, 5 |
| **10** | Shopper OTP Accounts, Persistent Cart & Wishlist | Medium | Phase 2, 7 |
| **11** | Integrations Hub (BYO Keys) & Multi-Gateway Payments + COD | High | Phase 2, 5, 7, 10 |
| **12** | Orders v2, Fulfilment Lifecycle & Manual Orders | Medium-High | Phase 11 |
| **13** | Shipping Providers (Delhivery/Shiprocket), Returns & Refunds | High | Phase 11, 12 |
| **14** | GST Invoicing Engine, PDFs, Credit Notes & GSTR-1 Export | High | Phase 12, 13 |
| **15** | Coupons v2, Automatic Discounts, SEO, Feeds, Pixels & Abandoned Cart | Medium-High | Phase 8, 10, 11 |
| **16** | Notification Engine (SMTP, MSG91/DLT, WhatsApp Cloud API) | Medium-High | Phase 2, 11, 12, 15 |
| **17** | Analytics v2, Funnel Events & Customer CRM | Medium | Phase 10, 12 |
| **18** | Shopit Super-Admin Panel (`admin.shopit.*`) | High | Phase 3, 5, 9, 16 |
| **19** | Performance Tuning, Security Hardening & Accessibility Audit | Medium | Phases 1–18 |
| **20** | VPS Production Deployment, Monitoring, Backups & Beta Launch | Medium | Phase 19 |

---

## Detailed Phase Specifications

### Phase 1 — Test Harness Setup & Critical Security Hotfixes
1. **Objective:** Restore Windows dev/test executables (`npm install`), install Vitest + Playwright tooling, and close every CRITICAL/HIGH security and data-integrity exploit in the existing MVP without altering `schema.prisma`.
2. **Business Value:** Prevents payment forgery, SSRF, open redirects, cross-tenant data leakage, and webhook-replay inventory corruption, while establishing automated unit, integration, security, and E2E regression tests before Phase 2+ builds begin.
3. **Reuse:** `dal.ts`, `store-resolution.ts`, `phonepe/checksum.ts`, `phonepe/config.ts`, `api/webhooks/phonepe/*`, `product-actions.ts`, `checkout-actions.ts`, `cart-actions.ts`, `wishlist-actions.ts`, `review-actions.ts`, `billing-actions.ts`.
4. **Files to Create / Modify:**
   - *Modify:* `package.json`, `next.config.ts`, `src/app/dev/phonepe-mock/page.tsx`, `src/lib/actions/phonepe-mock-actions.ts`, `src/lib/phonepe/config.ts`, `src/lib/phonepe/checksum.ts`, `src/lib/phonepe/client.ts`, `src/lib/store-resolution.ts`, `src/app/storefront/[subdomain]/layout.tsx`, `src/app/storefront/[subdomain]/cart/page.tsx`, `src/app/storefront/[subdomain]/order/[orderId]/confirmation/page.tsx`, `src/lib/theme.ts`, `src/lib/actions/product-actions.ts`, `src/lib/actions/cart-actions.ts`, `src/lib/actions/wishlist-actions.ts`, `src/lib/actions/checkout-actions.ts`, `src/lib/actions/review-actions.ts`, `src/lib/actions/billing-actions.ts`, `src/app/api/webhooks/phonepe/order/route.ts`, `src/app/api/webhooks/phonepe/subscription/route.ts`.
   - *Create:* `src/lib/validation.ts`, `src/components/storefront/clear-cart-on-paid.tsx`, `vitest.config.mts`, `playwright.config.ts`, `tests/unit/*.test.ts`, `tests/integration/*.test.ts`, `tests/e2e/*.spec.ts`.
5. **DB Changes:** **None in Phase 1** (revised from partial `M01`). Idempotency and atomic inventory guards use Prisma `$transaction` + conditional `updateMany` on existing `Payment.status`, `Order.status`, and `Product`/`ProductVariant.inventory`. Full `WebhookEventLog` and secondary indexes remain cleanly grouped in Phase 3 (`M01`).
6. **Backend:**
   - Gate `/dev/phonepe-mock` and `simulatePhonePeAction` (`NODE_ENV !== "production"` + `isMock`), and pin `callbackUrl`/`redirectUrl` to local app origins.
   - Remove hardcoded production fallback salt key; add `timingSafeEqual` + `saltIndex` check in `verifyChecksum`; include `path` in `postToPhonePe` checksum.
   - Require `domainStatus: "VERIFIED"` for custom domains in `getStoreByParam`; block `DRAFT`/`SUSPENDED` stores in `StorefrontLayout` (with optional owner-only `DRAFT` preview) and strictly require `store.status === "ACTIVE"` in `checkoutAction`.
   - Scope `cart/page.tsx`, `cart-actions.ts`, `wishlist-actions.ts`, `product-actions.ts` (`categoryId`), and `review-actions.ts` by `storeId` and `isActive: true`.
   - Add `src/lib/validation.ts` (`http:`/`https:` URL allowlist for `Product.images` & `logoUrl`, Zod checkout schema); handle `totalInPaise === 0` checkout directly; use collision-resistant `orderNumber`; defer cart cookie clearing until `PAID` confirmation via `ClearCartOnPaid`.
   - Add `try/catch` + Zod validation + `$transaction` conditional claim idempotency (`status: { in: ["INITIATED", "PENDING"] }`) + conditional `inventory >= qty` decrement in order webhook; add deterministic txn idempotency + plan-amount verification in subscription webhook; stop `subscribeToPlanAction` from downgrading an `ACTIVE` subscription to `PENDING` mid-checkout.
7. **Frontend:** Render `ClearCartOnPaid` on `OrderConfirmationPage` (and draft-preview banner if owner-preview is enabled); keep all existing UI flows intact.
8. **Security:** Add `poweredByHeader: false`, `X-Frame-Options: SAMEORIGIN`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, and production-only `Strict-Transport-Security` in `next.config.ts`.
9. **Dependencies:** Run `npm install` on Windows to regenerate `.bin` executables; install devDependencies `vitest`, `@vitejs/plugin-react`, `vite-tsconfig-paths`, `@playwright/test` (plus `tsx` already present).
10. **Steps:** (1) `npm install` + add test runner devDependencies & configs; (2) Add `src/lib/validation.ts` & `next.config.ts` headers; (3) Fix PhonePe config/checksum/mock-gate; (4) Fix tenant isolation (`store-resolution`, `layout`, `cart`, `product-actions`, `wishlist-actions`, `review-actions`); (5) Fix `checkout-actions`, `ClearCartOnPaid`, `billing-actions`, and webhook idempotency/transactions; (6) Write & run unit, integration, security (`SEC-*`), and Playwright E2E regression tests + `tsc` + `eslint` + `next build`.
11. **Tests:** Unit (`UT-07`, checksum & URL validation), Integration (`IT-01`, `IT-04`, concurrent stock guard), Security (`SEC-02..05`), Playwright E2E (signup -> store -> product -> cart -> mock checkout -> confirmation -> order fulfillment + failed-payment cart retention).
12. **Acceptance Criteria & Checklist:** Zero critical/high MVP flaws remain; `npm run lint`, `npx tsc --noEmit`, `npx prisma validate`, `npm run build`, and all Phase 1 Vitest + Playwright suites pass 100%.
13. **Risks & Rollback:** `StorefrontLayout` blocking `DRAFT` stores may surprise merchants previewing a newly created store; mitigate via owner-only `DRAFT` preview banner (or explicit decision) and keeping `prisma/seed.ts` demo store `ACTIVE`. All changes are code-only (no DB migration), so rollback is a clean `git revert`.

### Phase 2 — Infrastructure Foundation (Redis, BullMQ, Crypto, Storage, UI Shell)
1. **Objective:** Build the core SaaS infrastructure primitives: Redis + BullMQ worker (`ioredis`), versioned AES-256-GCM credential encryption (`INT-06`), image upload/optimization pipeline (`sharp` + Backblaze B2/S3 with local dev fallback, `CAT-08`), Redis sliding-window rate limiter, `/api/health`, and the shared UI component library + responsive store dashboard shell (`UX-01`, `UX-02`, `UX-03`).
2. **Business Value:** Unblocks all asynchronous features (notifications, abandoned carts, CSV imports, payment reconciliation), secures merchant BYO keys, enables mobile-first 360px store management, and prepares CDN-backed media handling.
3. **Reuse:** `src/app/globals.css`, `src/lib/design-tokens.ts`, `src/components/ui/{button,input}.tsx`, `src/components/dashboard/status-badge.tsx`, `src/lib/dal.ts`.
4. **Files to Create / Modify:**
   - *Modify:* `package.json` (add `ioredis`, `bullmq`, `sharp`, `@aws-sdk/client-s3`, `lucide-react`; add `"worker"` script), `src/app/dashboard/layout.tsx`, `next.config.ts` (allow configured CDN/storage image domains if needed).
   - *Create:* `src/lib/crypto.ts`, `src/lib/redis.ts`, `src/lib/rate-limit.ts`, `src/lib/storage.ts`, `src/workers/index.ts`, `src/app/api/health/route.ts`, `src/app/api/uploads/route.ts`, `src/app/dashboard/stores/[storeId]/layout.tsx`, `src/components/dashboard/store-nav.tsx`, `src/components/ui/{select,textarea,modal,drawer,table,tabs,toast,empty-state}.tsx`, `tests/unit/{crypto,rate-limit,storage-validation}.test.ts`, `tests/integration/health-and-queue.test.ts`.
5. **DB Changes:** None.
6. **Backend:**
   - `crypto.ts`: AES-256-GCM encrypt/decrypt with 12-byte random IV, 16-byte authTag, AAD binding (`${storeId}:${provider}`), and `v1:` key versioning for zero-downtime key rotation (`INTEGRATION_ENCRYPTION_KEY` / `INTEGRATION_ENCRYPTION_KEY_V2`).
   - `redis.ts` & `workers/index.ts`: Separate fast-fail producer connection (`maxRetriesPerRequest: 3`) and persistent BullMQ worker connection (`maxRetriesPerRequest: null`), worker heartbeat in Redis, and graceful `SIGTERM`/`SIGINT` shutdown.
   - `rate-limit.ts`: Redis sliding-window rate limiter with key-prefix isolation and dev/test memory fallback when `REDIS_URL` is unset in non-production.
   - `storage.ts` & `POST /api/uploads`: Authenticated merchant upload endpoint validating magic bytes (JPEG/PNG/WebP/GIF, max 5 MB), optimizing via `sharp` (resize max 1600px, WebP conversion, EXIF strip), uploading via `S3StorageAdapter` (Backblaze B2 / S3) when configured or `LocalDiskStorageAdapter` (`public/uploads/`) in local dev.
   - `GET /api/health`: Checks PostgreSQL `SELECT 1`, Redis `PING`, and worker heartbeat freshness.
7. **Frontend:**
   - Shared UI library (`Select`, `Textarea`, `Modal`, `Drawer`, `Table`, `Tabs`, `ToastProvider`, `EmptyState`).
   - Store-scoped responsive layout (`src/app/dashboard/stores/[storeId]/layout.tsx`) with desktop sidebar, mobile bottom navigation bar, and hamburger drawer usable at `360px` width without horizontal scroll.
8. **Security:** Fail fast in production if `INTEGRATION_ENCRYPTION_KEY` or `REDIS_URL` is missing/malformed; authenticate `POST /api/uploads` via `requireStoreOwnership`; validate image magic bytes (never trust `Content-Type` header alone) and re-encode via `sharp` to strip EXIF/polyglots.
9. **Dependencies:** Phase 1; Redis instance (local Redis or Docker `redis:7-alpine`) for queue/rate-limit integration tests.
10. **Tests:** `UT-01` (AES-256-GCM round-trip, tamper/AAD mismatch, key rotation), rate-limiter sliding-window tests, magic-byte & oversized upload rejection (`NEG-01`), `/api/health` + BullMQ job round-trip integration test, Playwright 360px mobile & desktop navigation layout check.
11. **Risks & Rollback:** `sharp` native binaries on Windows + Next.js bundling (`serverExternalPackages: ["sharp"]` may be needed in `next.config.ts`); local Redis may not be running on dev machine (`docker compose` or Redis service needed for integration tests). Zero DB changes keep rollback trivial.

### Phase 3 — Multi-Tenant Architecture, `StoreMember` RBAC & Activity Log
1. **Objective:** Execute Migration `M01` (`StoreMember`, `StoreInvite`, `ActivityLog`, `WebhookEventLog`, `User.sessionVersion`, `OrderItem.productId` `SetNull`, `Product.deletedAt`/`status`, and secondary indexes), replace single `Store.ownerId` checks with server-side RBAC (`STA-01`..`STA-03`), add instant `<1m` session revocation, and build the top-bar store switcher (`AUTH-05`), Staff Management, and Activity Log pages.
2. **Business Value:** Enables merchants to safely delegate catalog and order operations to team members with strict server-side permission boundaries and a full 180-day audit trail, while unblocking product archival/deletion without historical order FK errors.
3. **Reuse:** `src/lib/dal.ts`, `src/lib/auth.ts`, `src/lib/redis.ts`, `src/app/dashboard/page.tsx`, `src/components/dashboard/store-nav.tsx`, `src/components/ui/{table,select,modal,empty-state}.tsx`.
4. **Files to Create / Modify:**
   - *Modify:* `prisma/schema.prisma`, `prisma/seed.ts` (seed `StoreMember` `OWNER` for demo store), `src/types/next-auth.d.ts`, `src/lib/auth.ts`, `src/lib/dal.ts`, `src/app/api/uploads/route.ts`, `src/app/dashboard/page.tsx`, `src/app/dashboard/layout.tsx`, `src/app/dashboard/stores/[storeId]/layout.tsx`, `src/components/dashboard/store-nav.tsx`, `src/app/storefront/[subdomain]/layout.tsx`, all store dashboard pages & server actions (`billing`, `category`, `custom-field`, `discount`, `domain`, `order`, `product`, `store`).
   - *Create:* `prisma/migrations/<ts>_m01_rbac_audit_indexes/migration.sql` (with inline SQL backfills for `StoreMember` and `Product.status`), `src/lib/rbac.ts`, `src/lib/audit.ts`, `src/lib/actions/staff-actions.ts`, `src/app/dashboard/stores/[storeId]/staff/page.tsx`, `src/app/dashboard/stores/[storeId]/activity/page.tsx`, `src/app/dashboard/invites/[token]/page.tsx`, `src/components/dashboard/store-switcher.tsx`, `src/components/dashboard/staff-manager.tsx`, `tests/unit/rbac.test.ts`, `tests/integration/rbac-and-revocation.test.ts`, `tests/e2e/staff-rbac.spec.ts`.
5. **DB Changes:** Migration `M01` (additive + inline SQL backfill; keeps `Store.ownerId` and `Product.isActive` populated for safe rollback).
6. **Backend:**
   - `rbac.ts`: Declarative permission matrix matching PRD Sec 3.1 (`OWNER`, `MANAGER`, `ORDER_STAFF`, `CATALOG_STAFF`) for `ANALYTICS_VIEW`, `CATALOG_READ/WRITE`, `ORDERS_READ/SHIP/CANCEL_REFUND`, `DISCOUNTS_WRITE`, `THEME_WRITE`, `INTEGRATIONS_READ/WRITE`, `DOMAINS_READ/WRITE`, `BILLING_MANAGE`, `STAFF_MANAGE`, `STORE_DELETE`.
   - `dal.ts` & `auth.ts`: `sessionVersion` stored in JWT and verified via Redis (`shopit:user_sv:<id>`, 60s TTL, DB fallback on miss) + `requireStorePermission(storeId, permission)` checking active `StoreMember`.
   - `staff-actions.ts`: `inviteStaffAction` (hashed token, 7-day expiry, dev invite link shown/returned when email isn't configured yet), `acceptInviteAction`, `updateStaffRoleAction`, `revokeStaffAction` (deactivates `StoreMember`, increments `User.sessionVersion`, updates Redis immediately).
   - `audit.ts`: `logActivity(...)` recording product, category, discount, domain, order, theme, and staff mutations into `ActivityLog` (180-day filterable log).
7. **Frontend:**
   - Top-bar `StoreSwitcher` listing all stores the user belongs to + their role badge.
   - Store sidebar/nav filtered by member role (UI convenience only; server enforces everything) + new **Staff** and **Activity log** tabs.
   - Staff management page (invite form, pending invites list with copyable invite link, active members table with role selector & revoke action).
   - Activity log page (filterable by staff member and action type, paginated).
8. **Security:** Invite tokens stored as SHA-256 hashes (`tokenHash`); only `OWNER` can invite/change roles/revoke staff or manage billing; revoked staff locked out within `<1m` (instant via Redis); direct action/route calls by forbidden roles rejected.
9. **Dependencies:** Phase 1 & Phase 2 (`redis.ts`, UI components); working `DATABASE_URL` in `.env` for running `prisma migrate dev`.
10. **Tests:** `UT-02` (complete 4-role × capability matrix), `IT-08` (member revocation invalidates active session + `requireStorePermission` rejects forbidden roles + `StoreMember` backfill verification), `SEC-01` (cross-store & cross-role isolation), `E2E-14` (Owner invites `ORDER_STAFF` -> staff accepts -> can ship/view orders -> blocked from billing/settings/product edits -> Owner revokes -> staff signed out).
11. **Risks & Rollback:** Keeping `Store.ownerId` synced during store creation ensures full backward compatibility. Modifying `OrderItem.productId` to nullable `SetNull` must preserve all existing `OrderItem.productId` values. Rolling back `M01` can be done via a reverse migration if needed without losing `Store.ownerId` data.

### Phase 4 — Auth v2, Marketing Site & Merchant Onboarding Wizard
1. **Objective:** Upgrade signup/login (mobile OTP, email verify, lockout, password reset, optional Google OAuth), refresh marketing + `/pricing` + legal pages (`MKT-01`..`04`, `AUTH-01`..`04`), and build the 8-step autosaved Onboarding Wizard (`ONB-01`..`08`).
2. **Business Value:** Hits the "Go live in ≤ 30 minutes" KPI and blocks unverified merchants from going live.
3. **Reuse:** `src/app/page.tsx`, `auth-actions.ts`, `create-store-form.tsx`, `store-resolution.ts` (`slugify`, `isReservedSubdomain`).
4. **DB Changes:** `OtpChallenge`, `PasswordResetToken`, `StoreProfile`, `PolicyPage`, `User` phone/lockout/2FA fields.
5. **Backend:** Rate-limited OTP service (`Mock` + MSG91/SES), GSTIN checksum + state parser, live `/api/subdomains/check` (`< 300ms`), sample product loader/remover, policy generator, Go-Live readiness validator.
6. **Frontend:** `/pricing` with monthly/yearly toggle, `/terms`, `/privacy`, `/refund-policy`, `/acceptable-use`, `/contact`, 8-step Onboarding Wizard with autosave, QR poster & WhatsApp share screen.
7. **Tests:** `UT-06`, `E2E-01`, `E2E-02`, `E2E-03`, brute-force lockout negative tests.
8. **Risks & Rollback:** Keep old `/dashboard/stores/new` route redirecting into Step 1 of wizard; feature-flag Google OAuth if credentials aren't configured yet.

### Phase 5 — SaaS Subscription Billing (Razorpay) & Plan Entitlements
1. **Objective:** Replace PhonePe Autopay with `BillingProvider` (Razorpay Subscriptions + Mock), 14-day Growth trial, proration/downgrade checks, dunning + 7d grace period, DB-driven `assertEntitlement`, and SaaS GST invoices (`BIL-01`..`09`).
2. **Business Value:** Unlocks Shopit's recurring revenue engine and enforces plan limits cleanly.
3. **Reuse:** `src/app/dashboard/stores/[storeId]/billing/page.tsx`, `Plan`/`Subscription` models.
4. **DB Changes:** Migration `M03` (`Plan.entitlements`, `yearlyPriceInPaise`, `Subscription` `TRIALING`/`HALTED`/grace fields, `BillingInvoice`, `PlanCoupon`).
5. **Backend:** `BillingProvider` interface (`razorpay-billing.ts`, `mock-billing.ts`), `/api/webhooks/razorpay/billing` (raw-body HMAC + `WebhookEventLog`), trial/dunning BullMQ jobs, `assertEntitlement`.
6. **Frontend:** Billing page with Razorpay Checkout modal, proration preview, cancel-at-period-end, downloadable GST billing invoice PDFs, trial countdown banner, upgrade prompts.
7. **Tests:** `UT-03`, `IT-06` (Billing contract), `E2E-13`, webhook replay tests.
8. **Risks & Rollback:** Preserve `PHONEPE_LEGACY` read compatibility for any seeded mock subscriptions; test Razorpay subscription webhook ordering carefully.

### Phase 6 — Product Catalog v2, Media Pipeline & 3-Option Variant Matrix
1. **Objective:** Upgrade catalog to 3-option variant matrix (`CAT-02`), MRP/% off, cost price, video, HSN/GST/weight/dimensions, nested categories + collections, size charts, FAQs, SEO fields, bulk edit grid, and BullMQ CSV import/export (`CAT-01`..`CAT-12`).
2. **Business Value:** Supports real multi-attribute Indian retail catalogs (apparel/footwear/electronics) and 1,000-row onboarding.
3. **Reuse:** `CustomFieldDefinition` (`CAT-10`), `product-actions.ts`, `category-actions.ts`.
4. **DB Changes:** Migration `M05` (non-destructive variant matrix backfill preserving `ProductVariant.id`s, `ProductOption`, `ProductOptionValue`, `Collection`, `SizeChart`, `ProductFaq`, `CsvImportJob`, `SlugRedirect`).
5. **Backend:** Variant diff/upsert logic (update existing `ProductVariant` rows in-place instead of `deleteMany`!), SSRF-safe CSV image fetcher worker, automatic collection evaluator, soft-delete (`deletedAt`) + `OrderItem.productId` `SetNull`.
6. **Frontend:** Drag-and-drop image uploader (up to 10), matrix variant builder, bulk edit spreadsheet grid, CSV mapping/error-report UI, searchable/filtered admin products list (`< 500ms`).
7. **Tests:** `UT-08`, `E2E-05`, `PERF-03` (10k products search), SSRF CSV URL negative tests.
8. **Risks & Rollback:** Variant backfill script MUST run inside transaction with pre/post row-count validation (`05_DATABASE_MIGRATION_PLAN.md`).

### Phase 7 — Inventory Management & Checkout Stock Reservations
1. **Objective:** Add `trackInventory`, `lowStockThreshold`, `continueSellingOutOfStock`, `StockReservation` (10-min TTL), and automatic restock on cancel/return (`CAT-03`, `SHO-10`).
2. **Business Value:** Eliminates overselling during flash sales / concurrent checkouts.
3. **Reuse:** `analytics.ts` (`getLowStockProducts` rewritten as SQL query).
4. **DB Changes:** `StockReservation` table (`M06` part 1).
5. **Backend:** `SELECT ... FOR UPDATE` stock reservation in checkout, BullMQ 10-min reservation expiry worker, idempotent inventory restock ledger.
6. **Frontend:** Stock badges (`Sold out`, low-stock warning), dashboard low-stock threshold settings.
7. **Tests:** `IT-02` (5 parallel checkouts for 1 unit), `IT-03`, `E2E-06`.

### Phase 8 — Storefront Refactor, Theme Customiser v2 & Content Blocks
1. **Objective:** Eliminate 12-file template duplication, build split-screen live customiser (Draft/Publish), template switcher, reorderable home sections (`ThemeSection`), announcement bar, nav menus, static pages + contact inbox, search autocomplete + price/stock filters, product page enhancements + review moderation, WhatsApp bubble, plan-gated badge, maintenance 503 (`STF-01`..`13`).
2. **Business Value:** Delivers brand-grade storefronts and high mobile conversion without losing Lighthouse ≥ 85.
3. **Reuse:** `template-registry.tsx`, `card-style-registry.tsx`, `FilterBar`, `ProductGallery`, `ReviewForm`.
4. **DB Changes:** Migration `M08` (`ThemeSection`, `Menu`, `MenuItem`, `Page`, `ContactSubmission`, `Store.draftTheme`, `Review.isApproved`/`isVerifiedBuyer`).
5. **Backend:** Clean storefront routing (`basePath`), DB-pushed price/in-stock filtering + pagination, review moderation actions, contact form persistence.
6. **Frontend:** Shared `BaseProductDetail` + section renderer across all 6 templates, split-screen preview iframe with mobile/desktop toggle, sticky mobile Add-to-Cart, zoom, size chart modal, WhatsApp FAB.
7. **Tests:** `E2E-04`, `E2E-07`, `E2E-18` (`axe-core`).
8. **Risks & Rollback:** Keep all 6 template visual identities intact while deduplicating inner JSX; test URL routing on both custom domains and `?store=` dev mode.

### Phase 9 — Custom Domains, Caddy On-Demand TLS & Redis Host Cache
1. **Objective:** Full `Domain` model (`apex` + `www`), registrar NS detection + guides, A/CNAME/TXT DNS checker + 2-min polling, `/api/internal/domain-allowed` Caddy `ask` endpoint, 301 primary redirects, 60s Redis host cache, and daily SSL/DNS health monitor (`DOM-01`..`08`).
2. **Business Value:** Delivers "Custom domain -> HTTPS live ≤ 15 min" with `< 5ms` routing lookup.
3. **Reuse:** `domain-actions.ts`, `proxy.ts`, `store-resolution.ts`.
4. **DB Changes:** Migration `M02` (`Domain` table + backfill).
5. **Backend:** Domain normalizer, DNS `resolve4`/`resolveCname`/`resolveTxt`/`resolveNs`, Redis domain cache invalidation on domain change, Caddy `Caddyfile`.
6. **Frontend:** Guided DNS wizard with registrar-specific screenshots, per-record status pills & plain-language fix hints, primary domain switcher.
7. **Tests:** `E2E-15`, `SEC-04`, `PERF-01` (cache hit `< 5ms`).

### Phase 10 — Shopper OTP Accounts, Persistent Cart & Wishlist
1. **Objective:** Per-store shopper OTP login (`SHO-01`, `SHO-02`), DB-backed `Cart`/`CartItem` + `WishlistItem` synced across devices, saved addresses, coupon preview & free-shipping bar on `/cart` (`SHO-03`).
2. **Business Value:** Enables 3-tap repeat checkout and abandoned-cart recovery.
3. **Reuse:** `cart.ts`, `cart-actions.ts`, `wishlist.ts`, `OtpChallenge`.
4. **DB Changes:** `Customer`, `CustomerAddress`, `Cart`, `CartItem`, `WishlistItem` (`M06` part 2).
5. **Backend:** Isolated `shopper-auth.ts` (`aud === storeId`), guest-to-customer cart merge on login, 1-tap post-order account creation.
6. **Frontend:** Shopper login drawer/modal, `/account` (profile, addresses, order history), enhanced `/cart`.
7. **Tests:** `SEC-06` (cross-store shopper isolation), `E2E-08`.

### Phase 11 — Integrations Hub (BYO Keys) & Multi-Gateway Payments + COD
1. **Objective:** Build Settings -> Integrations hub (`INT-01`..`08`), `PaymentProvider` adapters (Razorpay, PhonePe v2 OAuth, Cashfree, COD, Mock) (`PAY-01`..`05`), one-page phone-first checkout (`SHO-04`, `SHO-06`), live confirmation polling (`SHO-07`), and 15-min stuck-payment reconciliation (`PAY-04`).
2. **Business Value:** Merchants receive funds directly into their own gateway accounts with 0% Shopit commission.
3. **Reuse:** Refactor `src/lib/phonepe/*` into `src/lib/payments/phonepe.ts` (OAuth v2).
4. **DB Changes:** Migration `M04` (`MerchantIntegration`, generalized `Payment`, `Refund`).
5. **Backend:** Encrypted credential storage + masked UI DTOs, unified `/api/webhooks/payments/[provider]/[storeId]`, COD fee/min/max/OTP rules, BullMQ reconciliation & health monitor (alert on 5 consecutive failures).
6. **Frontend:** Integrations hub with guided setup drawers + Test Connection + copyable webhook URL/secret, one-page checkout with live breakdown & multi-method selector, live order confirmation status polling.
7. **Tests:** `IT-06` (4-provider contract suite), `E2E-09`, `E2E-10`, `SEC-01`.

### Phase 12 — Orders v2, Fulfilment Lifecycle & Manual Orders
1. **Objective:** Paginated Orders list with status tabs/search/filters (`ORD-01`), `/orders/[orderId]` detail view with `OrderEvent` timeline (`ORD-02`), manual phone/WhatsApp order + payment link (`ORD-06`), cancel + restock (`ORD-07`), CSV export (`ORD-11`), public `/track` page (`SHO-08`).
2. **Business Value:** Fast daily order operations and shopper self-service tracking.
3. **Reuse:** `orders/page.tsx`, `order-actions.ts`, `StatusBadge`.
4. **DB Changes:** Extended `Order` / `OrderStatus` / `OrderEvent` (`M06` part 3).
5. **Backend:** Cursor/offset pagination, search across orderNumber/phone/name/AWB, state-machine transition validator.
6. **Frontend:** Orders workspace, `/track` unauthenticated lookup by order number + phone.
7. **Tests:** `PERF-03` (`< 1s` on 10k orders), `E2E-11`.

### Phase 13 — Shipping Providers (Delhivery / Shiprocket), Returns & Refunds
1. **Objective:** `ShippingProvider` adapter (`Delhivery`, `Shiprocket`, `Self-ship`, `Mock`), shipping charge rules, pincode serviceability/EDD check (`SHP-01`..`04`, `SHO-05`), 1-click ship + bulk 50-order ship + A4/4×6 labels + manifest PDF (`ORD-03`..`05`), COD remittance dashboard (`ORD-09`), returns queue + reverse pickup + full/partial refunds (`ORD-08`, `SHO-09`, `PAY-05`).
2. **Business Value:** Delivers the "ship an order in one click" promise and handles Indian COD/RTO reality.
3. **DB Changes:** `ShippingRule`, `Shipment`, `ShipmentEvent`, `ReturnRequest`, `ReturnItem`, `Refund`.
4. **Backend:** Delhivery & Shiprocket API clients, courier webhook + 30-min polling sync, BullMQ bulk shipping job, gateway/manual refund processor.
5. **Frontend:** Checkout pincode checker, 1-click Ship modal, bulk action bar, Returns & COD dashboards, shopper return request form.
6. **Tests:** `IT-07`, `E2E-11`, `E2E-12`.

### Phase 14 — GST Invoicing Engine, PDFs, Credit Notes & GSTR-1 Export
1. **Objective:** `TaxSettings`, atomic FY-wise `InvoiceSequence`, CGST+SGST vs IGST engine, Tax Invoice & Bill of Supply PDF generation (`< 3s`), sequential `CreditNote` on refunds, GSTR-1 CSV export (`GST-01`..`07`).
2. **Business Value:** Built-in Indian GST compliance with zero third-party app fees.
3. **DB Changes:** Migration `M07` (`TaxSettings`, `InvoiceSequence`, `Invoice`, `InvoiceLine`, `CreditNote`, `OrderItem` tax snapshots).
4. **Backend:** Pure GST calculator (`gst/calculator.ts`), PostgreSQL row-locked `InvoiceSequence`, server-side PDF generator (`pdfkit` or `@react-pdf/renderer`), GSTR-1 CSV serializer.
5. **Frontend:** Settings -> Tax/GST form, downloadable invoice/credit note buttons on order detail, confirmation page, and GSTR-1 report export.
6. **Tests:** `UT-04`, `IT-05` (20 concurrent invoices), `E2E-09`, `E2E-12`.

### Phase 15 — Coupons v2, Automatic Discounts, SEO, Feeds, Pixels & Abandoned Cart
1. **Objective:** Advanced coupons + automatic discounts (`MAR-01`, `MAR-02`), abandoned-cart capture & 1h/24h recovery (`MAR-03`), per-store `sitemap.xml`/`robots.txt`/JSON-LD/301 slug redirects (`MAR-04`), Google/Meta product feeds (`MAR-05`), GA4/GTM/Meta Pixel (`MAR-06`), newsletter & social proof (`MAR-07`, `MAR-08`).
2. **Business Value:** Drives merchant organic traffic and recovers lost checkouts.
3. **DB Changes:** `AbandonedCart`, `NewsletterSubscriber`, expanded `Discount` (`M09` part 1).
4. **Tests:** `UT-05`, `E2E-16`, Rich Results & XML feed validation.

### Phase 16 — Notification Engine (Email, SMS/DLT, WhatsApp Cloud API)
1. **Objective:** `NotificationChannel` adapters (Shopit SES + BYO SMTP, MSG91/DLT, WhatsApp Cloud API, Mock), event×channel settings, editable email templates, BullMQ 3× retry + `NotificationLog`, merchant alerts, marketing unsubscribe (`MSG-01`..`03`, `NOT-01`..`05`, `ORD-10`).
2. **Business Value:** Automates shopper trust updates and merchant order alerts.
3. **DB Changes:** `NotificationSetting`, `NotificationTemplate`, `NotificationLog` (`M09` part 2).
4. **Tests:** Channel contract tests, retry/backoff integration test, unsubscribe enforcement test.

### Phase 17 — Analytics v2, Funnel Events & Customer CRM
1. **Objective:** KPI cards with date range & period comparison, payment split & top-cities charts (`ANA-01`, `ANA-02`), first-party privacy-friendly funnel tracking (`ANA-03`), Customers directory + phone merge + CSV export (`ANA-04`).
2. **Business Value:** Actionable business intelligence for growing D2C brands.
3. **DB Changes:** `AnalyticsEvent` (`M09` part 3).
4. **Backend:** Replace JS aggregation in `analytics.ts` with PostgreSQL `GROUP BY` / `SUM` queries.
5. **Tests:** Analytics reconciliation test against Orders CSV export totals.

### Phase 18 — Shopit Super-Admin Panel (`admin.shopit.*`)
1. **Objective:** Isolated `admin` subdomain + `AdminUser` auth with mandatory TOTP 2FA, platform MRR/ARR/GMV overview, merchant management (extend trial, coupon, suspend/reactivate), audited read-only impersonation (masking secrets), Plan & Template editors, Domain/SSL monitor, announcements, support notes, BullMQ/webhook retry UI (`ADM-01`..`11`).
2. **Business Value:** Operational control center for Shopit support, finance, and ops.
3. **DB Changes:** `AdminUser`, `AdminAuditLog`, `ImpersonationSession`, `PlatformAnnouncement`, `MerchantSupportNote` (`M09` part 4).
4. **Tests:** `SEC-07`, `E2E-17`.

### Phase 19 — Performance Tuning, Security Hardening & UX Polish
1. **Objective:** Storefront ISR / Redis data caching + on-demand revalidation, `Cmd+K` global search (`UX-05`), inline help drawer (`UX-04`), unsaved-changes guard (`UX-07`), i18n message catalogue (`UX-08`), `axe-core` WCAG 2.1 AA fixes (`UX-06`), `k6` load tests (`PERF-01`..`03`), full penetration test sweep.
2. **Tests:** `PERF-01..03`, `E2E-18`, full regression suite.

### Phase 20 — VPS Production Deployment, Monitoring, Backups & Beta Launch
1. **Objective:** Provision Linux VPS, Caddy + wildcard + on-demand TLS, systemd web/worker services, CI/CD pipeline, Sentry + uptime alerts, nightly encrypted Postgres backups + WAL archiving + restore drill, usability testing with 5 merchants (`UX-09`), and 10-merchant beta launch.
2. **Completion Checklist:** All items in `09_DEPLOYMENT_AND_OPERATIONS.md` Section 7 signed off.
