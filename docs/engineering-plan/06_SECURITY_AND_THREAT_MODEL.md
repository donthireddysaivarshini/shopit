# 06 — Security, Threat Model, Tenant Isolation & Reliability Design

**Approach:** Threat-model-driven review assuming attackers actively tamper with URL params, `FormData`, cookies, Server Action bound arguments, IDs, webhook payloads, host headers, and external URLs. Includes the **Payment, Inventory & Order Reliability** state machines and sequence diagrams.

---

## 1. Threat Model & Attack Vector Analysis

| Attack Surface / Threat | Current Exposure in MVP | Target Control & Design |
|---|---|---|
| **Server Action Argument Tampering** (`storeId`, `subdomainParam`, `categoryId`, `productId`) | `createProductAction`/`updateProductAction` accept unverified `categoryId` (`product-actions.ts:78,130`); `addToCartAction` & `checkoutAction` accept client-bound `storeId`/`subdomainParam`. | Never trust client-passed `storeId` on storefronts—derive from verified host/context. In dashboard actions, enforce `requireStorePermission(storeId, perm)` **and** verify every child FK (`categoryId`, `collectionIds`, `sizeChartId`) with `where: { id, storeId }`. |
| **Cookie Manipulation (`shopit_cart_*`, `shopit_wishlist_*`)** | Plain JSON cookies; `cart/page.tsx:17-20` queries `Product` by cookie IDs without `storeId` or `isActive`, leaking other tenants' products. | Move cart/wishlist persistence to DB (`Cart`/`CartItem`) keyed by `Customer.id` or an **HMAC-signed opaque `guestToken`** cookie (`httpOnly`, `sameSite: "lax"`, `secure` in prod). Always filter `Product` queries by `{ storeId, status: "ACTIVE" }`. |
| **Unverified Host / Custom Domain Hijacking** | `store-resolution.ts` matches `customDomain` without checking `domainStatus === "VERIFIED"`; `StorefrontLayout` serves `DRAFT` stores. | `getStoreByHost` must require `Domain.status = "VERIFIED"` AND `Store.status = "ACTIVE"`. Caddy `ask` endpoint (`/api/internal/domain-allowed`) must return `200` **only** for verified domains on non-suspended stores, restricted via internal secret / loopback + rate limiting. |
| **Payment Forgery & SSRF (`/dev/phonepe-mock`)** | **CRITICAL:** `simulatePhonePeAction` runs in production, signs payloads with real `PHONEPE_SALT_KEY`, `fetch()`es `formData.callbackUrl` (SSRF), and `redirect(formData.redirectUrl)` (Open Redirect). | Hard-disable `/dev/phonepe-mock` and `simulatePhonePeAction` when `NODE_ENV === "production"` OR `BILLING_MOCK !== "true"` (return `404` / throw `Forbidden`). Even in dev, pin `callbackUrl`/`redirectUrl` to local origin allowlist. |
| **Webhook Forgery & Replay Attacks** | Order webhook has no idempotency (replays decrement inventory twice); subscription webhook resets `currentPeriodEnd` on replay; `config.ts` falls back to hardcoded salt key; `checksum.ts` lacks `timingSafeEqual`. | 1. Fail startup if prod secrets are missing (zero fallback defaults).<br>2. Verify signatures against **raw request body** (`await req.text()`) using `crypto.timingSafeEqual`.<br>3. Store-specific webhook secret + `webhookToken` in URL.<br>4. Insert `WebhookEventLog(provider, storeId, eventId)` first; duplicates return `200 { deduplicated: true }`. |
| **Stored XSS via URLs (`Product.images`, `logoUrl`)** | `parseImages` accepts `javascript:` URLs; `themeSchema.logoUrl` uses `z.string().url()` (allows `javascript:` / `data:`). | Enforce strict `http:` / `https:` URL schema (`z.string().url().refine(u => ["http:", "https:"].includes(new URL(u).protocol))`). Prefer B2/S3 keys served from trusted CDN hostnames. |
| **File Upload Abuse** | No upload endpoint yet. | Use presigned B2/S3 uploads with max size (`5 MB`), MIME magic-byte check (`image/jpeg|png|webp|avif`), re-encoding through `sharp` (strips EXIF & executable polyglots), and private/randomized object keys. |
| **SSRF in CSV Image Fetch / DNS** | Future `CAT-06` CSV import fetches external image URLs. | Block RFC1918/loopback/link-local/metadata IPs (`127.0.0.0/8`, `10.0.0.0/8`, `169.254.169.254`, `::1`), disallow redirects to private IPs, enforce 5s timeout & 10 MB cap. |
| **SQL Injection** | Prisma parameterized queries protect standard calls. | Never use `$queryRawUnsafe`; use `$queryRaw` tagged templates only for atomic `InvoiceSequence` / `StockReservation` SQL. |
| **CSRF** | Next.js Server Actions check `Origin` vs `Host` automatically; API route handlers do not unless checked. | Configure `allowedOrigins` carefully for custom domains vs dashboard root host; require JSON `Content-Type` + session/CSRF token on any authenticated `/api/*` POST routes. |
| **Brute Force & OTP Abuse** | No rate limits on `loginAction`, `signupAction`, `checkoutAction`, `submitReviewAction`, or `verifyDomainAction`. | Redis sliding-window rate limits:<br>- Login: 5 failed attempts -> 15m lock + IP throttle<br>- OTP send: max 1/30s per phone, 5/15m per IP<br>- Checkout: 10/min per IP<br>- Reviews: 5/hr per IP + verified shopper/session<br>- Caddy `ask` & webhooks: rate-limited at Caddy + app layer. |
| **Session Revocation & Cross-Surface Mixing** | JWT sessions valid for 30 days even if staff removed. | Store `sessionVersion` on `User` (cached in Redis); DAL rejects stale JWTs within `< 60s`. Use **distinct cookie names & secrets/claims** for Merchant (`__Host-shopit_merchant`), Shopper (`shopit_shopper_<storeId>` scoped strictly by `storeId`), and Super-Admin (`__Host-shopit_admin`). |
| **BYO Secret Leakage** | Not yet built. | AES-256-GCM encryption (`src/lib/crypto.ts`) with env master key (`INTEGRATION_ENCRYPTION_KEY`), random 12-byte IV, AAD = `${storeId}:${provider}`, key version tag. Return only `credentialMask` (`****1234`) to UI; never expose secrets during admin impersonation (`ADM-05`). |
| **HTTP Security Headers** | Missing in `next.config.ts`. | Add `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `X-Frame-Options: SAMEORIGIN`, and nonce/allowlist-based `Content-Security-Policy`. |

---

## 2. Central Tenant Isolation & Authorization Policy

Developers must **never** remember to sprinkle `storeId` filters ad-hoc across pages and actions. Enforce isolation centrally:

1. **Merchant DAL (`src/lib/dal.ts`):**
   - `requireUser()` -> verifies JWT `role === "MERCHANT"` and `user.sessionVersion === cachedVersion`.
   - `requireStorePermission(storeId, permission)` -> queries `StoreMember` (`where: { storeId_userId: { storeId, userId }, isActive: true }`) + `Store` + `Subscription` (`Plan`), checks PRD Section 3.1 permission matrix (`OWNER`, `MANAGER`, `ORDER_STAFF`, `CATALOG_STAFF`), throws `ForbiddenError` (HTTP 403) if unauthorized or `NotFoundError` if not a member.
   - `requireEntitlement(storeId, capability)` -> reads `Plan.entitlements` + checks active trial/grace window; returns typed `EntitlementError` prompting upgrade (`BIL-07`).
   - `scopedStoreClient(storeId)` -> factory wrapping Prisma queries or typed repository methods (`productsRepo(storeId)`, `ordersRepo(storeId)`) that hard-bind `storeId` into every `where` and verify foreign keys (`categoryId`, `collectionId`, `variantId`) belong to `storeId` before writes.
2. **Shopper DAL (`src/lib/shopper-dal.ts`):**
   - `resolveActiveStore(host)` -> returns only `ACTIVE` (or maintenance-flagged) stores.
   - `getShopperSession(storeId)` -> verifies shopper JWT's `aud === storeId` so a shopper token from Store A is rejected on Store B.
3. **Admin DAL (`src/lib/admin-dal.ts`):**
   - `requireAdmin(role)` -> verifies separate `AdminUser` session + mandatory 2FA verified flag + host === `admin.<rootDomain>`. Merchant JWTs are rejected immediately.

---

## 3. Payment, Inventory & Order Reliability Architecture

### Payment & Inventory Reservation Sequence

```mermaid
sequenceDiagram
    actor Shopper
    participant Checkout as checkoutAction
    participant DB as PostgreSQL ($transaction)
    participant Gateway as PaymentProvider (Razorpay/PhonePe/Cashfree)
    participant Webhook as Webhook Handler
    participant Worker as BullMQ Worker

    Shopper->>Checkout: Submit order (Prepaid)
    Checkout->>DB: BEGIN TX
    DB->>DB: Lock Product/Variant rows (FOR UPDATE)
    DB->>DB: Check available = inventory - SUM(ACTIVE StockReservation)
    alt Insufficient stock
        DB-->>Checkout: ROLLBACK -> Return "Out of stock"
    end
    DB->>DB: Create Order (PENDING_PAYMENT), OrderItem snapshots, Payment (INITIATED), StockReservation (expiresAt = +10m)
    DB-->>Checkout: COMMIT
    Checkout->>Gateway: createOrder(amountInPaise, orderId)
    Checkout-->>Shopper: Return gateway checkout / redirect (Cart NOT cleared yet)

    Note over Worker: Delayed job queued for T+10m to expire reservation
    Gateway->>Webhook: POST /api/webhooks/payments/[provider]/[storeId]
    Webhook->>Webhook: Verify signature using rawBody + decrypted webhookSecret
    Webhook->>DB: INSERT WebhookEventLog (UNIQUE provider, storeId, eventId)
    alt Duplicate event
        Webhook-->>Gateway: 200 OK (deduplicated)
    end
    Webhook->>DB: BEGIN TX
    Webhook->>DB: Verify amount == Payment.amountInPaise & Payment != SUCCESS
    Webhook->>DB: UPDATE Payment = SUCCESS, Order = CONFIRMED
    Webhook->>DB: UPDATE Product/Variant SET inventory = inventory - qty (WHERE inventory >= qty)
    Webhook->>DB: UPDATE StockReservation = CONSUMED, DELETE CartItems
    Webhook->>DB: INSERT OrderEvent
    DB-->>Webhook: COMMIT
    Webhook->>Worker: Enqueue generate-invoice + send-notifications
    Webhook-->>Gateway: 200 OK
```

### Reliability Rules Across All Edge Cases

| Scenario | Prevention Mechanism |
|---|---|
| **Duplicate order creation (double-click)** | Checkout sends client-generated `idempotencyKey` stored on `Order` (`@@unique([storeId, idempotencyKey])`); double submit returns existing `PENDING_PAYMENT` order. |
| **Concurrent checkout for last unit (`SHO-10`)** | `SELECT ... FOR UPDATE` on `Product`/`ProductVariant` rows inside checkout `$transaction`, checking `inventory - activeReservations >= requestedQty` before inserting `StockReservation`. |
| **Abandoned payment locks stock** | BullMQ delayed job at `T+10m` transitions expired `ACTIVE` `StockReservation` rows to `RELEASED` (and marks stale `PENDING_PAYMENT` orders `FAILED` after reconciliation check confirms no payment). |
| **Stuck `PENDING` payments (`PAY-04`)** | BullMQ cron every 5 min queries `Payment` where `status IN ('INITIATED', 'PENDING')` and `createdAt < now - 15m`, calls `PaymentProvider.fetchStatus()`, and applies the same atomic confirmation/failure transition if gateway settled without delivering webhook. |
| **Duplicate webhooks / repeated stock decrement** | `WebhookEventLog` unique `(provider, storeId, eventId)` + inside TX guard `WHERE payment.status <> 'SUCCESS'` and `StockReservation.status = 'ACTIVE'`. |
| **Incorrect payment amount tampering** | Server computes `totalInPaise` exclusively from DB prices, discounts, shipping rules, and GST; webhook asserts `webhookAmountInPaise === payment.amountInPaise` before marking `CONFIRMED`. |
| **Partial / full refunds & double refund** | `Refund` initiation locks `Payment` row (`FOR UPDATE`), verifies `SUM(processed+initiated refunds) + requested <= payment.amountInPaise`, sets unique `idempotencyKey` with gateway, and generates sequential `CreditNote` upon `PROCESSED`. |
| **Cancellation & RTO restock** | Restocking writes an `OrderEvent(type: "INVENTORY_RESTOCKED")` inside `$transaction`; guarded so cancelling + RTO or repeated webhook never double-restocks. |
| **COD vs Prepaid** | COD skips gateway & `StockReservation`, atomically decrements `inventory` (`WHERE inventory >= qty`) on `CONFIRMED` placement (after optional OTP verification if total > COD OTP threshold), and records manual bank/UPI reference on refund (`PAY-05`). |

---

## 4. Mandatory Pre-Production Security Fixes (Launch Blockers)

1. Disable `/dev/phonepe-mock` and `simulatePhonePeAction` in production + restrict local URLs.
2. Remove hardcoded fallback `PHONEPE_SALT_KEY` and refactor to PhonePe v2 OAuth / per-store `MerchantIntegration` encrypted via AES-256-GCM.
3. Restrict `getStoreByHost` to `Domain.status = "VERIFIED"` + `Store.status = "ACTIVE"`, and require `Store.status === "ACTIVE"` in `checkoutAction`.
4. Fix `cart/page.tsx` (`storeId` + `status`), `product-actions.ts` (`categoryId` ownership), and `review-actions.ts` (`productId` belongs to store).
5. Enforce `WebhookEventLog` idempotency + `$transaction` stock reservation/commit.
6. Replace `Store.ownerId` checks with RBAC `requireStorePermission` + `sessionVersion` revocation.
7. Add Redis rate limiting on auth, OTP, checkout, reviews, DNS checks, and Caddy `ask` endpoint.
8. Validate image/logo URLs (`https:`/`http:` only) and deploy HTTP security headers.
