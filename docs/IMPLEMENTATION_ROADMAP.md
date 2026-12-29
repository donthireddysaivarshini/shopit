# Shopit — Phase 1 Implementation Roadmap

> **Out of date (28 Dec 2026).** This file describes an older plan with other phase numbers, and its
> "complete" marks were not confirmed when the code was checked. Do not use it to decide what is done.

This roadmap sequences Phase 1 delivery into **7 dependency-ordered modules (M1–M7)** so the existing local MVP stays functional throughout development while closing all security gaps and delivering every PRD requirement (`MKT`, `AUTH`, `ONB`, `BIL`, `INT`, `PAY`, `SHP`, `MSG`, `CAT`, `STF`, `DOM`, `SHO`, `ORD`, `GST`, `MAR`, `NOT`, `ANA`, `STA`, `ADM`, `UX`).

```mermaid
flowchart LR
    M1["M1: Security Hardening, RBAC & Core Infra"] --> M2["M2: Auth, Onboarding & SaaS Billing"]
    M1 --> M3["M3: Integrations Hub, BYO Payments & Checkout"]
    M2 --> M3
    M3 --> M4["M4: Shipping, Fulfilment, Returns & GST"]
    M1 --> M5["M5: Catalog Matrix, Storefront Builder & Custom Domains"]
    M3 --> M6["M6: Notifications, Abandoned Cart & Growth"]
    M4 --> M6
    M5 --> M6
    M2 --> M7["M7: Analytics v2, Super-Admin & Launch Hardening"]
    M4 --> M7
    M6 --> M7
```

---

## Module 1 (M1): Security Hardening, RBAC, Design System & Core Infrastructure

**Why first:** Every subsequent module depends on tenant isolation, RBAC, encrypted credentials, Redis/BullMQ, object storage, and test tooling.

### Features
- Immediate security fixes on existing MVP: gate `/dev/phonepe-mock` + `simulatePhonePeAction` behind `NODE_ENV !== "production"` + mock-mode check; enforce `domainStatus === "VERIFIED"` & `store.status === "ACTIVE"` on storefronts; scope `cart/page.tsx` by `storeId`; validate `categoryId` ownership; add webhook idempotency + atomic transactions; add URL protocol allowlist & security headers.
- Multi-user staff RBAC (`StoreMember`, `StoreInvite`) & permission-checked DAL (`STA-01`, `STA-02`), activity log (`STA-03`).
- AES-256-GCM encryption utility (`INT-06`).
- Redis + BullMQ worker process, rate limiter, and S3/Backblaze B2 + `sharp` image pipeline (`CAT-08`).
- Shared UI component library & responsive dashboard shell (`UX-01`, `UX-02`, `UX-03`).
- Health check endpoint (`/api/health`) & unit/E2E test setup (Vitest + Playwright).

### Existing Files to Modify
- [src/lib/dal.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/dal.ts) — replace `requireStoreOwnership` with `requireStorePermission(storeId, permission)` + `sessionVersion` check returning 403/401.
- [src/lib/store-resolution.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/store-resolution.ts) — filter `domainStatus: "VERIFIED"`, add Redis/in-memory 60s cache (`DOM-08`).
- [src/app/storefront/[subdomain]/layout.tsx](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/app/storefront/[subdomain]/layout.tsx) — block `DRAFT` and `SUSPENDED` stores (and maintenance mode 503).
- [src/app/storefront/[subdomain]/cart/page.tsx](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/app/storefront/[subdomain]/cart/page.tsx) — add `storeId: store.id, isActive: true`.
- [src/lib/actions/product-actions.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/actions/product-actions.ts) — verify `categoryId` belongs to `storeId`; sanitize image URLs (`https:`/`http:` only).
- [src/lib/actions/phonepe-mock-actions.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/actions/phonepe-mock-actions.ts) & [src/app/dev/phonepe-mock/page.tsx](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/app/dev/phonepe-mock/page.tsx) — block in production; restrict `callbackUrl`/`redirectUrl` to local origin.
- [src/app/dashboard/layout.tsx](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/app/dashboard/layout.tsx) & [src/app/dashboard/page.tsx](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/app/dashboard/page.tsx) — query `StoreMember`, add sidebar + mobile bottom nav + store switcher.
- [next.config.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/next.config.ts) — add security headers (`HSTS`, `X-Content-Type-Options`, `Referrer-Policy`, `CSP`).
- [prisma/schema.prisma](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/prisma/schema.prisma) — add M1 models & indexes.

### New Files Required
- `src/lib/crypto.ts` (AES-256-GCM encrypt/decrypt with AAD + key versioning)
- `src/lib/rbac.ts` (permission matrix matching PRD Sec 3.1)
- `src/lib/rate-limit.ts` (Redis sliding-window rate limiter)
- `src/lib/redis.ts` & `src/workers/index.ts` (BullMQ queues + worker entrypoint)
- `src/lib/storage.ts` (S3/B2 presigned upload + `sharp` WebP/AVIF pipeline)
- `src/lib/audit.ts` (`logActivity` helper for `ActivityLog`)
- `src/app/api/health/route.ts` & `src/app/api/uploads/route.ts`
- `src/components/ui/{select,textarea,modal,drawer,table,tabs,toast,empty-state}.tsx`
- `src/app/dashboard/stores/[storeId]/staff/page.tsx` & `src/app/dashboard/stores/[storeId]/activity/page.tsx`
- `vitest.config.ts`, `playwright.config.ts`

### Database Changes
- Add `StoreMember` (`OWNER|MANAGER|ORDER_STAFF|CATALOG_STAFF`), `StoreInvite`, `ActivityLog`, `WebhookEventLog`.
- Add `sessionVersion` on `User` for <1-min staff revocation.
- Add secondary indexes on `Order`, `Product`, `Payment`, `Subscription`, `Review`.
- Backfill `StoreMember` (`OWNER`) for every existing `Store.ownerId`.

### Testing & Risks
- **Testing:** Unit tests for `crypto.ts`, `rbac.ts`, `rate-limit.ts`; integration tests verifying 403 responses for forbidden roles and cross-tenant `categoryId`/cart/domain isolation.
- **Risks:** Next.js Server Actions returning `notFound()` vs `403` errors to client forms — standardize a typed `ActionResult<T>` wrapper; keep `Store.ownerId` synced during transition.

---

## Module 2 (M2): Marketing Site, Auth v2, Onboarding Wizard & SaaS Billing

### Features
- Marketing landing page refresh, DB-driven `/pricing` (monthly/yearly toggle), template demo links, legal pages (`MKT-01`..`MKT-04`).
- Merchant email + mobile OTP signup/login, email verification, forgot-password, 5-attempt lockout, optional Google OAuth & owner 2FA (`AUTH-01`..`AUTH-05`, `STA-04`).
- 8-step autosaved onboarding wizard, live `< 300ms` subdomain availability check, GSTIN checksum + state derivation, sample product loader/remover, policy generator, launch readiness score (`ONB-01`..`ONB-08`).
- `BillingProvider` interface + Razorpay Subscriptions + Mock mode (`BIL-01`..`BIL-09`), 14-day Growth trial, proration/downgrade checks, dunning + 7-day grace period, `assertEntitlement` gating, GST SaaS billing invoices.

### Existing Files to Modify
- [src/app/page.tsx](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/app/page.tsx), [src/app/login/page.tsx](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/app/login/page.tsx), [src/app/signup/page.tsx](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/app/signup/page.tsx)
- [src/lib/auth.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/auth.ts) & [src/lib/actions/auth-actions.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/actions/auth-actions.ts)
- [src/lib/actions/store-actions.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/actions/store-actions.ts) & [src/app/dashboard/stores/[storeId]/page.tsx](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/app/dashboard/stores/[storeId]/page.tsx)
- [src/app/dashboard/stores/[storeId]/billing/page.tsx](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/app/dashboard/stores/[storeId]/billing/page.tsx) & [src/lib/actions/billing-actions.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/actions/billing-actions.ts)
- [prisma/seed.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/prisma/seed.ts) (seed Starter/Growth/Pro plans with structured `entitlements` JSON + template SVG previews).

### New Files Required
- `src/lib/billing/` (`provider.ts`, `razorpay-billing.ts`, `mock-billing.ts`, `entitlements.ts`)
- `src/app/api/webhooks/razorpay/billing/route.ts`
- `src/lib/otp.ts` & `src/lib/gstin.ts`
- `src/app/pricing/page.tsx`, `src/app/(legal)/{terms,privacy,refund-policy,acceptable-use,contact}/page.tsx`, `src/app/forgot-password/page.tsx`, `src/app/reset-password/page.tsx`
- `src/app/dashboard/stores/[storeId]/onboarding/page.tsx` & `src/app/api/subdomains/check/route.ts`
- `src/workers/billing-jobs.ts` (trial T-3/T-1 reminders, grace period expiry)

### Database Changes
- Enhance `User` (`phone`, `phoneVerifiedAt`, `failedLoginAttempts`, `lockedUntil`, `twoFactorEnabled`).
- Add `OtpChallenge`, `PasswordResetToken`, `StoreProfile`, `PolicyPage`, `BillingInvoice`, `PlanCoupon`.
- Enhance `Plan` (`yearlyPriceInPaise`, `entitlements` Json, `razorpayMonthlyPlanId`, `razorpayYearlyPlanId`, `isActive`) and `Subscription` (`TRIALING|HALTED|COMPLETED`, `trialEndsAt`, `gracePeriodEndsAt`, `cancelAtPeriodEnd`, `razorpaySubscriptionId`, `pendingPlanId`).

### API Integrations & Dependencies
- Razorpay Subscriptions API (HMAC-SHA256 webhook verification); Platform SMS/Email OTP sender; QR code generator (`qrcode`).
- Depends on M1 (`crypto`, `rate-limit`, BullMQ).

### Testing & Risks
- **Testing:** Unit tests for GSTIN checksum and plan proration/entitlements; contract tests for `BillingProvider` (Razorpay + Mock); Playwright E2E for signup -> trial -> onboarding wizard -> go live -> upgrade.
- **Risks:** Replacing `basic`/`pro` plans in DB without breaking existing seeded `Subscription` rows — provide idempotent plan migration/mapping.

---

## Module 3 (M3): Integrations Hub, BYO Payment Gateways & Shopper Checkout v2

### Features
- Settings -> Integrations hub with guided setup drawers, format validation, Test Connection, per-store webhook URLs/secrets, health monitor (`INT-01`..`INT-08`).
- `PaymentProvider` adapter (`Razorpay`, `PhonePe OAuth`, `Cashfree`, `Mock`) + `COD` configuration (`PAY-01`..`PAY-05`), server-side verification, 15-min stuck-payment reconciliation, full/partial refunds.
- Shopper OTP accounts (`SHO-01`, `SHO-02`), DB-synced cart (`SHO-03`), one-page phone-first checkout with pincode autofill & live tax/shipping breakdown (`SHO-04`..`SHO-06`), 10-min inventory reservation (`SHO-10`), live polling on confirmation (`SHO-07`), public order tracking (`SHO-08`).

### Existing Files to Modify
- [src/lib/phonepe/client.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/phonepe/client.ts), [checksum.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/phonepe/checksum.ts), [config.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/phonepe/config.ts) — refactor into `PhonePePaymentProvider` using per-store decrypted credentials and current OAuth Standard Checkout.
- [src/app/api/webhooks/phonepe/order/route.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/app/api/webhooks/phonepe/order/route.ts) — unify under `/api/webhooks/payments/[provider]/[storeId]` with idempotent `WebhookEventLog` + atomic stock commit.
- [src/lib/actions/checkout-actions.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/actions/checkout-actions.ts) & [src/components/storefront/checkout-form.tsx](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/components/storefront/checkout-form.tsx)
- [src/lib/cart.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/cart.ts) & [src/lib/actions/cart-actions.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/actions/cart-actions.ts)
- [src/app/storefront/[subdomain]/order/[orderId]/confirmation/page.tsx](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/app/storefront/[subdomain]/order/[orderId]/confirmation/page.tsx)

### New Files Required
- `src/lib/payments/` (`provider.ts`, `razorpay.ts`, `cashfree.ts`, `phonepe.ts`, `mock.ts`, `registry.ts`)
- `src/lib/shopper-auth.ts` (per-store isolated shopper JWT/session cookie)
- `src/app/api/webhooks/payments/[provider]/[storeId]/route.ts`
- `src/app/api/storefront/[subdomain]/orders/[orderId]/status/route.ts` (live confirmation polling)
- `src/app/dashboard/stores/[storeId]/integrations/page.tsx` & `src/lib/actions/integration-actions.ts`
- `src/app/storefront/[subdomain]/account/{page,login}.tsx` & `src/app/storefront/[subdomain]/track/page.tsx`
- `src/workers/payment-reconciliation.ts`

### Database Changes
- Add `MerchantIntegration`, `Refund`, `Customer`, `CustomerAddress`, `Cart`, `CartItem`, `StockReservation`.
- Enhance `Order` (`customerId`, `paymentMethod`, `codFeeInPaise`, `shippingFeeInPaise`, `taxTotalInPaise`, `isTaxInclusive`, `inventoryReservedUntil`, extended `OrderStatus`).
- Enhance `Payment` (`provider`, `storeId`, `providerOrderId`, `providerPaymentId`).

### Testing & Risks
- **Testing:** Contract tests for Razorpay, PhonePe, Cashfree, and Mock adapters; concurrency tests for `StockReservation` (2 shoppers buying last unit); webhook replay & signature tamper tests.
- **Risks:** PhonePe API mismatch (salt-key v1 vs OAuth v2) — verify live PhonePe Standard Checkout docs before finalizing adapter; shopper session cookie leakage across subdomains if cookie `Domain` attribute is misconfigured.

---

## Module 4 (M4): Shipping, Order Fulfilment, Returns & GST Invoicing

### Features
- `ShippingProvider` adapter (`Delhivery`, `Shiprocket`, `Self-ship`), shipping charge rules, pincode serviceability (`SHP-01`..`SHP-04`, `SHO-05`).
- Orders dashboard v2: status tabs, search, filters, pagination, `/orders/[orderId]` detail view, 1-click ship, bulk ship + thermal/A4 label PDFs, packing slip/manifest PDF, manual/WhatsApp order + payment link, cancel+refund+restock, returns queue & reverse pickup, COD dashboard, order CSV export (`ORD-01`..`ORD-11`, `SHO-09`).
- Full GST engine: `TaxSettings`, FY-wise atomic `InvoiceSequence`, CGST+SGST vs IGST calculation, tax invoice & Bill of Supply PDF, credit notes, GSTR-1 CSV export (`GST-01`..`GST-07`).

### Existing Files to Modify
- [src/app/dashboard/stores/[storeId]/orders/page.tsx](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/app/dashboard/stores/[storeId]/orders/page.tsx) & [src/lib/actions/order-actions.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/actions/order-actions.ts)
- [src/app/dashboard/stores/[storeId]/settings/page.tsx](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/app/dashboard/stores/[storeId]/settings/page.tsx) (add Tax/GST & Shipping tabs/sections)

### New Files Required
- `src/lib/shipping/` (`provider.ts`, `delhivery.ts`, `shiprocket.ts`, `self-ship.ts`, `mock.ts`, `rates.ts`)
- `src/lib/gst/` (`calculator.ts`, `invoice-number.ts`, `pdf-generator.ts`, `gstr1-export.ts`)
- `src/app/api/webhooks/shipping/[provider]/[storeId]/route.ts`
- `src/app/dashboard/stores/[storeId]/orders/[orderId]/page.tsx`, `returns/page.tsx`, `cod/page.tsx`
- `src/app/dashboard/stores/[storeId]/settings/{tax,shipping}/page.tsx`
- `src/app/api/dashboard/stores/[storeId]/invoices/[invoiceId]/pdf/route.ts`
- `src/workers/{shipping-jobs,tracking-sync}.ts`

### Database Changes
- Add `TaxSettings`, `ShippingRule`, `Shipment`, `ShipmentEvent`, `ReturnRequest`, `ReturnItem`, `OrderEvent`, `Invoice`, `InvoiceLine`, `CreditNote`, `InvoiceSequence`.
- Enhance `OrderItem` with HSN, GST rate, taxable value, CGST/SGST/IGST snapshots.

### API Integrations & Dependencies
- Delhivery B2C API & Shiprocket API; PDF library (`@react-pdf/renderer` or `pdfkit` / Puppeteer-free server PDF); depends on M1 (BullMQ, storage) & M3 (payments/refunds).

### Testing & Risks
- **Testing:** Extensive unit tests for GST engine (intra-state vs inter-state, tax-inclusive vs exclusive, shipping tax, rounding, credit notes); concurrency tests for `InvoiceSequence` gapless numbering; Delhivery/Shiprocket staging contract tests.
- **Risks:** Courier API rate limits/latency on bulk 50-order booking — must run via BullMQ background jobs with per-order partial failure reporting (`ORD-04`).

---

## Module 5 (M5): Catalog Matrix, Storefront Customiser & Custom Domains + SSL

### Features
- Variant matrix (up to 3 options, non-destructive migration from flat variants), MRP/% off, cost price, video, HSN/GST/weight/dimensions, `ACTIVE/DRAFT/ARCHIVED`, nested categories, manual/smart collections, size charts, FAQs, SEO fields, bulk edit grid, bulk CSV import/export (`CAT-01`..`CAT-12`).
- Split-screen live theme customiser (Draft/Publish), template switcher in `/customize`, configurable home page sections (`ThemeSection`), announcement bar, nav menus, static pages + contact inbox, search autocomplete + price/stock filters, product page enhancements + review moderation, WhatsApp chat bubble, plan-gated "Powered by Shopit", maintenance mode (`STF-01`..`STF-13`).
- Custom domain v2: registrar detection + guides, A/CNAME/TXT checker with auto-polling, Caddy on-demand TLS ask endpoint (`/api/internal/domain-allowed`), primary domain + 301 redirects, daily domain/SSL health monitor (`DOM-01`..`DOM-08`).

### Existing Files to Modify
- [src/components/dashboard/product-form.tsx](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/components/dashboard/product-form.tsx), [variant-editor.tsx](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/components/dashboard/variant-editor.tsx), [src/lib/actions/product-actions.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/actions/product-actions.ts)
- [src/app/dashboard/stores/[storeId]/customize/page.tsx](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/app/dashboard/stores/[storeId]/customize/page.tsx) & [src/lib/theme.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/theme.ts)
- [src/components/storefront/templates/*](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/template-registry.tsx) — extract shared `BaseProductDetail` and section renderer to eliminate 6x duplication.
- [src/lib/product-discovery.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/product-discovery.ts) & [src/components/storefront/discovery/filter-bar.tsx](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/components/storefront/discovery/filter-bar.tsx) — add DB pagination, price range, in-stock filter, and JSONB indexing/filtering.
- [src/proxy.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/proxy.ts) & [src/lib/actions/domain-actions.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/actions/domain-actions.ts) — 301 primary-domain redirects & cached lookup.

### New Files Required
- `src/app/api/internal/domain-allowed/route.ts` (rate-limited, loopback/secret-protected Caddy `ask` endpoint)
- `deploy/Caddyfile`
- `src/app/dashboard/stores/[storeId]/{collections,size-charts,reviews,pages,navigation}/page.tsx`
- `src/app/dashboard/stores/[storeId]/products/{import,bulk-edit}/page.tsx`
- `src/components/storefront/sections/*`, `whatsapp-bubble.tsx`, `announcement-bar.tsx`
- `src/workers/{csv-import,domain-monitor}.ts`

### Database Changes
- Add `ProductOption`, `ProductOptionValue`, `Collection`, `ProductCollection`, `SizeChart`, `ProductFaq`, `CsvImportJob`, `ThemeSection`, `Menu`, `MenuItem`, `Page`, `ContactSubmission`, `Domain`, `SlugRedirect`.
- Enhance `Product`, `ProductVariant`, `Category`, `Review`, `Store`.

### Risks
- Migrating flat `ProductVariant` rows to option-matrix without breaking existing cart/order IDs (must preserve existing IDs and prices).
- Refactoring storefront URLs away from `/storefront/[subdomain]/...` on custom domains without breaking local `?store=` dev fallback.

---

## Module 6 (M6): Notification Engine, Abandoned Cart & Growth/SEO

### Features
- `NotificationChannel` adapters: Shopit/BYO SMTP (`nodemailer`), MSG91 + DLT templates, Meta WhatsApp Cloud API (`MSG-01`..`MSG-03`), event×channel toggles, editable email templates, BullMQ retries + `NotificationLog`, merchant alerts, unsubscribe links (`NOT-01`..`NOT-05`, `ORD-10`).
- Coupons v2 (`FREE_SHIPPING`, `BXGY`, min order, max cap, usage limits, targeting, specific rejection messages) & automatic discounts (`MAR-01`, `MAR-02`).
- Abandoned-cart capture & 1h/24h multi-channel recovery (`MAR-03`).
- Per-store `sitemap.xml`, `robots.txt`, JSON-LD Product/Offer/Review/Breadcrumb, canonical URLs, 301 slug redirects (`MAR-04`), Google Merchant Center & Meta catalog feeds (`MAR-05`), GA4/GTM/Meta Pixel (`MAR-06`), newsletter capture & social proof (`MAR-07`, `MAR-08`).

### Existing Files to Modify
- [src/lib/actions/discount-actions.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/actions/discount-actions.ts) & [src/lib/actions/checkout-actions.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/actions/checkout-actions.ts)
- [src/app/storefront/[subdomain]/layout.tsx](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/app/storefront/[subdomain]/layout.tsx) & [products/[slug]/page.tsx](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/app/storefront/[subdomain]/products/[slug]/page.tsx) (metadata, canonicals, JSON-LD, pixels)

### New Files Required
- `src/lib/notifications/` (`channel.ts`, `smtp.ts`, `msg91.ts`, `whatsapp.ts`, `mock.ts`, `dispatcher.ts`)
- `src/lib/discounts/evaluator.ts`
- `src/app/storefront/[subdomain]/sitemap.xml/route.ts`, `robots.txt/route.ts`, `feeds/{google.xml,meta.csv}/route.ts`
- `src/app/dashboard/stores/[storeId]/notifications/page.tsx`, `marketing/{abandoned-carts,seo,pixels}/page.tsx`
- `src/workers/{notifications,abandoned-cart,feeds}.ts`

### Database Changes
- Add `NotificationSetting`, `NotificationTemplate`, `NotificationLog`, `AbandonedCart`, `NewsletterSubscriber`.
- Enhance `Discount` with rule types, limits, and targeting relations.

### Testing & Risks
- **Testing:** Unit tests for discount evaluator (`PERCENT`, `FIXED`, `FREE_SHIPPING`, `BXGY`, caps, exclusions); contract tests for SMTP/MSG91/WhatsApp; Rich Results JSON-LD & Merchant Center XML validation.
- **Risks:** CSP headers blocking merchant-configured GA4/GTM/Meta Pixel scripts — requires nonce or strict allowlisted pixel script loader; double-firing `Purchase` pixel event on confirmation page reloads (guard with `sessionStorage` / server flag).

---

## Module 7 (M7): Analytics v2, Super-Admin Panel & Production Hardening

### Features
- Analytics v2: date ranges, period comparison, AOV, conversion rate, returning rate, orders-by-status, prepaid vs COD split, top cities, privacy-friendly funnel tracking, Customers directory + phone merge + CSV export (`ANA-01`..`ANA-04`).
- Shopit Super-Admin panel (`admin.shopit.*` domain) with separate `AdminUser` auth + mandatory 2FA, platform KPIs (MRR/ARR/GMV), merchant search/actions (extend trial, coupon, suspend), read-only audited impersonation, Plan & Template management, Domain/SSL monitor, announcements, support notes, BullMQ/webhook retry dashboard (`ADM-01`..`ADM-11`).
- Global `Cmd+K` search (`UX-05`), inline help drawer (`UX-04`), unsaved-changes guard (`UX-07`), i18n message catalogue (`UX-08`), accessibility `axe-core` audit (`UX-06`), merchant usability testing (`UX-09`), VPS + Caddy + pm2/systemd + automated encrypted Postgres backups + Sentry observability (PRD Sec 20).

### Existing Files to Modify
- [src/proxy.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/proxy.ts) — route `admin.<root-domain>` to `/admin/*` with strict host & session isolation.
- [src/lib/analytics.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/analytics.ts) & [src/app/dashboard/stores/[storeId]/analytics/page.tsx](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/app/dashboard/stores/[storeId]/analytics/page.tsx) — push aggregations into SQL/Prisma instead of JS filtering.

### New Files Required
- `src/app/admin/**` (separate login, 2FA, overview, merchants, plans, templates, domains, announcements, queues/webhooks)
- `src/lib/admin-auth.ts`
- `src/app/dashboard/stores/[storeId]/customers/page.tsx`
- `src/app/api/storefront/[subdomain]/events/route.ts` (first-party funnel collector)
- `deploy/backup.sh`, `deploy/ecosystem.config.js`

### Database Changes
- Add `AdminUser`, `AdminAuditLog`, `ImpersonationSession`, `PlatformAnnouncement`, `MerchantSupportNote`, `AnalyticsEvent`.

### Testing & Risks
- **Testing:** Security verification that merchant JWTs cannot access `/admin/*` (`ADM-01`), impersonation never exposes decrypted `MerchantIntegration` secrets (`ADM-05`), `axe-core` accessibility CI check, full Playwright E2E suite (`signup -> onboarding -> pay -> ship -> GST invoice -> refund`), and backup restore drill.
- **Risks:** Single-VPS resource contention (Next.js + BullMQ workers + Postgres + Redis + Caddy on 8 vCPU/16 GB) — enforce Postgres `max_connections` pooling, Redis memory limits, and BullMQ concurrency caps before onboarding beta merchants.
