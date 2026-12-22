# 03 — Target SaaS Architecture

**Architecture Style:** Modular Monolith (Next.js 16 App Router) + Dedicated Background Worker Process (BullMQ) + Caddy Reverse Proxy + PostgreSQL + Redis + S3-Compatible Object Storage.

> **Guiding Principle:** Keep the existing Next.js 16 + TypeScript + Tailwind 4 + PostgreSQL + Prisma 7 + Auth.js v5 stack. Do **not** split into microservices—separate concerns cleanly inside `src/lib/` domain modules and one shared-repo worker process.

---

## 1. System Component Diagram

```mermaid
flowchart TB
    subgraph Edge["Edge & TLS Layer (Caddy on VPS)"]
        Caddy["Caddy Reverse Proxy<br/>- Wildcard TLS (*.shopit.in)<br/>- On-Demand TLS for Custom Domains<br/>- /api/internal/domain-allowed check"]
    end

    subgraph AppTier["Web Tier (Next.js 16 App Router under PM2 / Systemd)"]
        Proxy["src/proxy.ts<br/>Host -> Store / Admin / Root Routing<br/>Redis Domain Cache (60s TTL)"]
        Marketing["Marketing & Pricing (/, /pricing, /login, /signup)"]
        Dashboard["Merchant Dashboard (/dashboard/stores/[storeId]/*)"]
        Storefront["Multi-Tenant Storefronts (/storefront/[storeId]/*)"]
        Admin["Super-Admin Panel (admin.shopit.in -> /admin/*)"]
        API["Route Handlers<br/>/api/auth/*, /api/webhooks/*, /api/internal/*, /api/health"]
    end

    subgraph CoreLib["Modular Domain Layer (src/lib/)"]
        DAL["Central DAL & RBAC (dal.ts, rbac.ts)<br/>Tenant Isolation + Entitlements"]
        Crypto["AES-256-GCM Secrets (crypto.ts)"]
        Adapters["Provider Adapters<br/>PaymentProvider | BillingProvider<br/>ShippingProvider | NotificationChannel"]
        GST["GST & PDF Engine (gst/, pdf/)"]
    end

    subgraph WorkerTier["Async Worker Tier (Node.js BullMQ Worker)"]
        BullMQ["BullMQ Workers<br/>- Notifications (Email/SMS/WhatsApp)<br/>- Abandoned Cart Recovery<br/>- Payment Reconciliation (15m)<br/>- Courier Tracking Sync & Bulk Ship<br/>- CSV Imports & Feed Generation<br/>- Domain DNS Health & Dunning"]
    end

    subgraph DataTier["Data & Managed Services"]
        PG[("PostgreSQL 15+ (Prisma 7)")]
        Redis[("Redis 7 (Cache, Rate Limit, BullMQ)")]
        B2["Backblaze B2 / S3 + CDN (Media, Labels, PDFs)"]
    end

    External["External Providers<br/>Razorpay | PhonePe v2 | Cashfree<br/>Delhivery | Shiprocket | SMTP | MSG91 | WhatsApp"]

    Caddy --> Proxy
    Proxy --> Marketing & Dashboard & Storefront & Admin
    Caddy -->|"Ask Check"| API
    Dashboard & Storefront & Admin & API --> DAL
    DAL --> Crypto & Adapters & GST
    Adapters & API --> BullMQ
    DAL --> PG
    API --> PG
    Proxy --> Redis
    DAL --> Redis
    BullMQ --> PG & Redis & B2 & External
    Adapters --> External & B2
```

---

## 2. Frontend vs. Backend Responsibilities

| Layer | Mechanism | Responsibility |
|---|---|---|
| **Server Components (`page.tsx`, `layout.tsx`)** | RSC on Node | Initial data fetching via DAL, tenant resolution, SSR SEO metadata + JSON-LD, passing non-secret DTOs to client components. **Never pass decrypted secrets or full ORM models with sensitive fields.** |
| **Client Components (`"use client"`)** | React 19 + React Hook Form + Zod | Interactive forms, variant matrix pickers, theme live-preview, charts (Recharts), optimistic cart updates, Razorpay Checkout modal triggers. |
| **Server Actions (`src/lib/actions/*`)** | Next.js RPC POST | Authenticated UI mutations (dashboard CRUD, cart/checkout, onboarding wizard). Must validate with Zod, enforce `requireStorePermission` / shopper auth, rate limit, log `ActivityLog`, and return typed `ActionResult<T>`. |
| **Route Handlers (`src/app/api/*`)** | Standard HTTP endpoints | External webhooks (raw body preserved for HMAC!), Auth.js endpoints, Caddy `ask` endpoint, health check, file presign/upload, PDF streaming downloads, XML/CSV product feeds, storefront polling endpoints. |
| **BullMQ Workers (`src/workers/*`)** | Separate Node process (`tsx` / compiled JS) | Long-running, retryable, scheduled, or fan-out work (notifications, bulk 50-order ship, CSV 1000-row import, payment reconciliation, tracking polling, abandoned-cart timers, dunning). |

---

## 3. Clean Storefront Routing & Multi-Tenancy Evolution

### Problem with Current Routing
Currently, `src/proxy.ts` rewrites `demo.shopit.in/cart` -> `/storefront/demo/cart`, and every `<Link>` inside templates hardcodes `/storefront/${subdomainParam}/...`. On `mybrand.com`, clicking a product changes the browser URL to `mybrand.com/storefront/__customdomain__mybrand.com/products/coffee` — breaking SEO canonicals and exposing internal sentinel prefixes.

### Target Routing Architecture
1. **`src/proxy.ts` Host Classification (with 60s Redis + LRU cache):**
   - `admin.shopit.in` -> rewrite to `/admin/*` (block `/dashboard`, `/storefront`).
   - `shopit.in` / `www.shopit.in` -> marketing, auth, `/dashboard/*` (plus local dev `?store=<slug>` fallback only when `NODE_ENV !== "production"`).
   - `<slug>.shopit.in` -> lookup `storeId` & `primaryDomain` in Redis cache. If store has a verified `primaryDomain`, return **HTTP 301** to `https://${primaryDomain}${path}`; otherwise rewrite internally to `/storefront/${storeId}${path}` and attach `x-shopit-store-id` header.
   - `<custom-host>` -> lookup verified `Domain` in Redis cache. If `isPrimary === false` and store has a primary domain (e.g., `apex` -> `www`), return **HTTP 301**; otherwise rewrite internally to `/storefront/${storeId}${path}`.
2. **Clean Public URLs:** Storefront components read `basePath` (empty string `""` on subdomain/custom domain, or `/?store=slug` / `/storefront/slug` only in local fallback) so public URLs are always clean (`https://mybrand.com/products/ethiopia-yirgacheffe`).

---

## 4. End-to-End Request Lifecycles (10 Core Flows)

### 1. Merchant Login
`Browser POST /login (loginAction)` -> Rate limiter (Redis: IP + email, 5 failures -> 15-min lock) -> Auth.js `Credentials` verifies `bcrypt` hash (plus OTP if `twoFactorEnabled`) -> Issues JWT containing `{ userId, sessionVersion, role: "MERCHANT" }` -> Redirects to `/dashboard` -> `requireUser()` checks `user.sessionVersion` against cached DB/Redis value.

### 2. Merchant Creating a Product
`ProductForm` (RHF + Zod) -> `uploadImage` presigned URL to B2/S3 (processed via `sharp` to WebP/AVIF) -> `createProductAction(storeId, payload)` -> `requireStorePermission(storeId, "CATALOG_WRITE")` -> `assertEntitlement(storeId, "MAX_PRODUCTS")` -> Validate `categoryId` & `collectionIds` belong to `storeId` -> `$transaction` creates `Product`, `ProductOption`, `ProductOptionValue`, `ProductVariant` rows + `ActivityLog` -> `revalidateTag("store:" + storeId)` -> Return `{ ok: true, productId }`.

### 3. Customer Visiting a Merchant's Subdomain (`aroma.shopit.in/products/beans`)
`Browser` -> `Caddy` (wildcard `*.shopit.in` TLS) -> `src/proxy.ts` resolves `aroma` via Redis (`< 5ms`) -> checks if primary custom domain redirects (301) or rewrites internally to `/storefront/<storeId>/products/beans` -> `StorefrontLayout` confirms `store.status === "ACTIVE"` and `!maintenanceMode` (else 404 or 503) -> RSC fetches cached product data + JSON-LD + theme CSS vars -> Renders HTML.

### 4. Customer Visiting a Merchant's Custom Domain (`www.aromacoffee.in`)
`Browser` -> `Caddy` checks `/api/internal/domain-allowed?domain=www.aromacoffee.in` (if cert not yet cached) -> Backend confirms `Domain` has `status = VERIFIED` and `Store.status = ACTIVE` -> Returns `200 OK` -> Caddy obtains Let's Encrypt cert via ACME -> Proxies to Next.js -> `src/proxy.ts` maps host to `storeId` -> Renders storefront cleanly at `https://www.aromacoffee.in/`.

### 5. Customer Adding a Product to Cart
`AddToCartForm` -> `addToCartAction(productId, variantId, qty)` -> Resolves `storeId` from verified host context (not untrusted client arg) -> Verifies `Product` (`storeId`, `status === "ACTIVE"`) & `ProductVariant` stock -> If logged-in `Customer`, upserts `Cart` + `CartItem` in PostgreSQL; if guest, creates/updates server `Cart` keyed by an **HMAC-signed HTTP-only `cartToken` cookie** (`shopit_cart_<storeId>`) -> Returns updated cart count. *(Server-backed `Cart` enables abandoned-cart recovery + cross-device merge on OTP login).*

### 6. Customer Completing Checkout (Prepaid or COD)
`CheckoutForm` (phone-first -> pincode serviceability & shipping/COD fee quote -> payment method) -> `checkoutAction` -> Zod validation + rate limit -> `$transaction`:
1. Re-fetch `Cart`, active `Product`/`ProductVariant` prices, `TaxSettings`, `ShippingRule`, and evaluate `Discount`.
2. Atomically reserve inventory (`StockReservation` with `expiresAt = now + 10m` and conditional check `available - reserved >= qty`).
3. Create `Order` (`PENDING_PAYMENT` for prepaid or `CONFIRMED` for COD), `OrderItem` snapshots (including HSN/GST split), and `Payment` (`INITIATED`).
4. If **COD** (or ₹0 order): commit stock decrement immediately, clear cart, enqueue invoice + notification jobs, redirect to `/order/[id]/confirmation`.
5. If **Prepaid**: decrypt merchant's `MerchantIntegration` credentials -> call `PaymentProvider.createOrder(...)` -> return gateway checkout payload (Razorpay modal / PhonePe or Cashfree redirect URL). Do **not** clear cart until payment is confirmed!

### 7. Payment Gateway Sending a Webhook
`Gateway` -> `POST /api/webhooks/payments/[provider]/[storeId]` -> Read **raw body** before parsing -> Fetch `MerchantIntegration` for `storeId` + `provider` -> Verify signature (`X-Razorpay-Signature` HMAC-SHA256 / Cashfree `x-webhook-timestamp + rawBody` / PhonePe Basic Auth) -> Write `WebhookEventLog` with `@@unique([provider, storeId, eventId])` (duplicate replay returns `200 { deduplicated: true }` immediately) -> Inside `$transaction`: mark `Payment = SUCCESS` (verify `amount === payment.amountInPaise`), `Order = CONFIRMED`, convert `StockReservation` into permanent inventory decrement, clear `Cart`, create `OrderEvent` -> Enqueue BullMQ jobs (`generate-invoice`, `send-order-confirmation`, `merchant-new-order-alert`).

### 8. Inventory Being Updated
- **Online Order Paid / COD Confirmed:** Conditional atomic SQL `UPDATE "ProductVariant" SET inventory = inventory - $qty WHERE id = $id AND inventory >= $qty` inside transaction; consumes `StockReservation`.
- **Reservation Expiry / Failed Payment:** BullMQ delayed job at `T+10m` marks expired `StockReservation` rows `RELEASED` so stock returns to available pool.
- **Order Cancelled / Returned:** `$transaction` increments inventory only once (guarded by `OrderEvent`/inventory ledger flag) and triggers refund if prepaid.
- **Merchant Manual Edit:** Updates `ProductVariant.inventory` in-place (preserving `id`!) and logs old/new stock in `ActivityLog`.

### 9. Merchant Receiving an Order Notification
Order transitions to `CONFIRMED` -> Enqueues `notification.dispatch` job in BullMQ -> Worker reads merchant `NotificationSetting` + `NotificationTemplate` -> Dispatches via `NotificationChannel` (Email via Shopit SES/SMTP or BYO SMTP, WhatsApp via BYO Cloud API, In-App badge) -> Records delivery status in `NotificationLog` -> Retries up to 3× with exponential backoff on transient failures.

### 10. Shopit Collecting Subscription Payments
Merchant signs up -> `Subscription` created in `TRIALING` (`trialEndsAt = now + 14d`, Growth entitlements) -> T-3 and T-1 BullMQ cron sends trial reminders -> Merchant picks Starter/Growth/Pro (Monthly/Yearly) -> `BillingProvider.createSubscription(...)` (Razorpay Subscriptions API) -> Webhook `POST /api/webhooks/razorpay/billing` verifies `X-Razorpay-Signature` + `WebhookEventLog` idempotency -> `subscription.activated` / `subscription.charged` updates `Subscription = ACTIVE`, `currentPeriodEnd`, generates Shopit SaaS GST `BillingInvoice` PDF -> `payment.failed` / `subscription.halted` enters 7-day `PAST_DUE` grace period + dunning emails/SMS; after 7 days, storefront shows "temporarily closed" while dashboard billing remains accessible.

---

## 5. Deployment Options & Infrastructure Recommendation

### Why Pure Vercel Alone Is Insufficient
1. **Custom Domains at Scale:** Vercel limits custom domains on Hobby/Pro and charges per-domain or requires Vercel for Platforms enterprise pricing for wildcard + thousands of arbitrary merchant domains.
2. **Long-Running Workers & Scheduling:** BullMQ workers (tracking sync, CSV 1000-row imports, 15-min payment reconciliation, abandoned-cart delayed jobs) require persistent worker processes, not ephemeral 10–60s serverless functions.
3. **Database Connection Pooling & Cost:** Serverless functions require external PgBouncer/Accelerate and separate Redis + worker hosting anyway, inflating INR monthly OpEx.

### Deployment Comparison

| Option | Monthly Cost (Phase 1) | Custom Domains + SSL | BullMQ Workers | Operational Complexity | Verdict |
|---|---|---|---|---|---|
| **A. Vercel + Managed Postgres + Upstash Redis + Render Worker** | High (~₹8k–₹20k+/mo, grows steeply with domains/bandwidth) | Complex / Enterprise plan needed for arbitrary SaaS domains | Separate worker host needed | Split observability across 4 vendors | **Not Recommended** for cost-sensitive INR SaaS |
| **B. Single Managed Linux VPS (8 vCPU / 16 GB) + Managed S3/B2 + Managed Email (SES)** | **Low (~₹2,500–₹4,500/mo)** (Hetzner / DigitalOcean BLR / AWS Lightsail) | **Built-in free via Caddy On-Demand TLS** | **Same host under systemd/PM2** | Moderate (requires backup & monitoring scripts) | **Recommended for Phase 1** (matches PRD Sec 21.1) |
| **C. Hybrid: VPS (Caddy + Next.js + BullMQ + Redis) + Managed PostgreSQL** | Medium (~₹5,000–₹7,500/mo) | Built-in free via Caddy | Same VPS | Low DB ops risk (automated managed backups/PITR) | **Recommended Upgrade at ~250+ active stores** |

**Final Recommendation:** Launch Phase 1 on **Option B** (Single Mumbai/Bangalore VPS running **Caddy + Next.js + BullMQ Worker + PostgreSQL 16 + Redis 7**, with **Backblaze B2 + Cloudflare CDN** for media/backups and **Amazon SES** for platform transactional email), keeping DB/Redis decoupled via env connection strings so upgrading to **Option C** (separate Managed Postgres) is a zero-code-change config swap.
