# Shopit — Security & Multi-Tenant Isolation Audit

> **Methodology:** Every server action (`src/lib/actions/*.ts`), API route (`src/app/api/**`), proxy/routing layer (`src/proxy.ts`, `src/lib/store-resolution.ts`), DAL (`src/lib/dal.ts`), auth config (`src/lib/auth.ts`), and storefront/dashboard page was inspected line-by-line.

---

## Executive Risk Summary

| Severity | Finding | Location |
|---|---|---|
| **CRITICAL** | Unauthenticated `/dev/phonepe-mock` & `simulatePhonePeAction` exposed in production — payment forgery + SSRF + Open Redirect | [phonepe-mock/page.tsx](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/app/dev/phonepe-mock/page.tsx), [phonepe-mock-actions.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/actions/phonepe-mock-actions.ts) |
| **HIGH** | Unverified custom domains & `DRAFT` stores are publicly served and allow checkout | [store-resolution.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/store-resolution.ts), [storefront/[subdomain]/layout.tsx](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/app/storefront/[subdomain]/layout.tsx), [checkout-actions.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/actions/checkout-actions.ts) |
| **HIGH** | Order webhook lacks idempotency & transaction atomicity (replay double-decrements inventory; race conditions oversell stock) | [api/webhooks/phonepe/order/route.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/app/api/webhooks/phonepe/order/route.ts), [checkout-actions.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/actions/checkout-actions.ts) |
| **HIGH** | Cross-tenant `categoryId` IDOR in `createProductAction` / `updateProductAction` | [product-actions.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/actions/product-actions.ts#L78) |
| **HIGH** | Cross-tenant product leakage in `/cart` page (missing `storeId` filter on cookie-sourced product IDs) | [storefront/[subdomain]/cart/page.tsx](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/app/storefront/[subdomain]/cart/page.tsx#L17-L20) |
| **HIGH** | Fallback hardcoded PhonePe salt key & weak checksum verification (no `timingSafeEqual`, no salt-index check, missing endpoint path in `/pg/v1/pay`) | [phonepe/config.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/phonepe/config.ts), [phonepe/checksum.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/phonepe/checksum.ts), [phonepe/client.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/phonepe/client.ts) |
| **MEDIUM** | Stored `javascript:` / untrusted URLs in `Product.images` & `Store.theme.logoUrl` | [product-actions.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/actions/product-actions.ts#L14), [product-image.tsx](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/components/storefront/product-image.tsx) |
| **MEDIUM** | Unauthenticated `submitReviewAction` does not verify `productId` belongs to `subdomainParam`'s store or `isActive` | [review-actions.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/actions/review-actions.ts) |
| **MEDIUM** | Zero rate limiting on login, signup, checkout, reviews, domain DNS checks, or webhooks | All actions & API routes |
| **MEDIUM** | Zero subscription plan feature/limit enforcement (`BIL-07`) & destructive plan downgrade on `subscribeToPlanAction` | [billing-actions.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/actions/billing-actions.ts), [product-actions.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/actions/product-actions.ts) |
| **LOW** | Missing HTTP security headers (`CSP`, `HSTS`, `X-Frame-Options`, `X-Content-Type-Options`) & JSON error handling on webhooks | [next.config.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/next.config.ts) |

---

## Detailed Audit by Security Domain

### 1. Multi-Tenant Data Isolation & Tenant Resolution

1. **Unverified Custom Domain Hijacking / Routing (`HIGH`):**
   - In [src/lib/store-resolution.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/store-resolution.ts#L14-L20), `getStoreByParam` executes:
     ```ts
     where: type === "subdomain" ? { subdomain: value } : { customDomain: value }
     ```
   - It does **not** filter `domainStatus: "VERIFIED"`. If any domain whose DNS points to Shopit's VPS is claimed by a store while `PENDING` or `FAILED`, Shopit serves that store on that domain.
2. **Cross-Tenant `categoryId` Association (`HIGH`):**
   - In [src/lib/actions/product-actions.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/actions/product-actions.ts#L78) and [L130](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/actions/product-actions.ts#L130), `categoryId` from `FormData` is persisted directly onto `Product` without verifying `prisma.category.findFirst({ where: { id: categoryId, storeId } })`. Merchant A can attach Merchant B's `categoryId` to Merchant A's products.
3. **Cart Page Missing `storeId` & `isActive` Scope (`HIGH`):**
   - In [src/app/storefront/[subdomain]/cart/page.tsx](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/app/storefront/[subdomain]/cart/page.tsx#L17-L20), `prisma.product.findMany` queries `where: { id: { in: cartItems.map(...) } }` **without `storeId: store.id` or `isActive: true`**. Because the cart cookie is plain unsigned JSON controllable by the browser, an attacker can put any store's `productId` into `shopit_cart_<storeId>` and read its product name, image URL, price, and variant names/prices (including hidden/draft products of other tenants).
4. **Checkout & Cart Actions Trust `storeId` / `subdomainParam` Arguments (`LOW-MEDIUM`):**
   - `addToCartAction(storeId, subdomainParam, productId, ...)` and `checkoutAction(storeId, subdomainParam, ...)` accept `storeId` and `subdomainParam` as bound client-callable arguments. While `checkoutAction` filters products by `storeId`, `addToCartAction` and `toggleWishlistAction` write cookies without verifying `productId` belongs to `storeId` or that `storeId` is active. Furthermore, `subdomainParam` is interpolated into `redirectUrl` (`${origin}/storefront/${subdomainParam}/order/...`); `subdomainParam` should be derived server-side or validated against `Store`.
5. **Draft Stores Served & Purchasable (`HIGH`):**
   - [src/app/storefront/[subdomain]/layout.tsx](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/app/storefront/[subdomain]/layout.tsx#L16) only returns `notFound()` when `store.status === "SUSPENDED"`. Stores in `DRAFT` (unverified merchant, no active subscription/trial) are publicly browseable and [checkoutAction](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/actions/checkout-actions.ts) allows placing orders on `DRAFT` or even `SUSPENDED` stores (since `checkoutAction` never checks `store.status`!).
6. **Review Action Cross-Store Binding (`MEDIUM`):**
   - [submitReviewAction](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/actions/review-actions.ts#L8-L31) creates a `Review` for any `productId` without checking that the product is active, exists in the store resolved by `subdomainParam`, or that the store is `ACTIVE`.

### 2. Authentication & Authorization

1. **No Rate Limiting or Brute-Force Lockout (`MEDIUM`):**
   - `loginAction` and `signupAction` have no IP/email rate limiting and no account lockout after 5 failed attempts (`AUTH-03`).
   - `signupAction` performs a `findUnique` check and returns `"An account with that email already exists."` (minor email enumeration vector).
2. **Stateless JWT Revocation Gap (`MEDIUM`):**
   - `src/lib/auth.ts` uses `session: { strategy: "jwt" }`. Once issued, a JWT remains valid until NextAuth's default maxAge (30 days), meaning revoking a staff member (`STA-01` requires sign-out within 1 minute) or suspending a user cannot take effect without checking a `sessionVersion` / `revokedAt` / Redis blocklist or DB session in the DAL.
3. **Host-Based Cookie / Auth Scoping Considerations:**
   - Auth.js session cookies on `localhost` vs `*.shopit.in` work cleanly when dashboard stays on the root host, but once Shopper OTP Auth (`SHO-01`) is added, **shopper sessions MUST be strictly isolated per store** (cookie or JWT claim `storeId` verified on every shopper request) so logging into Store A does not grant shopper session access on Store B, and merchant JWTs must never be accepted on super-admin routes (`ADM-01`).

### 3. Merchant Roles & Permissions

- **Current state:** `requireStoreOwnership(storeId)` in [src/lib/dal.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/dal.ts#L15-L25) checks `store.ownerId === user.id` and calls `notFound()` (404) on failure.
- **Audit check:** Every dashboard page and every merchant server action (`billing-actions`, `category-actions`, `custom-field-actions`, `discount-actions`, `domain-actions`, `order-actions`, `product-actions`, `store-actions`) calls `requireStoreOwnership(storeId)`.
- **PRD Gap:** There is no `StoreMember` table and no permission enforcement (`OWNER`, `MANAGER`, `ORDER_STAFF`, `CATALOG_STAFF`). Future implementation must enforce a central `requireStorePermission(storeId, permission)` in `dal.ts` that returns HTTP 403 (`STA-02`), especially protecting integration secrets (`OWNER` only) and refunds (`OWNER`/`MANAGER` only).

### 4. API & Server Action Security

1. **Unprotected `/dev/phonepe-mock` & `simulatePhonePeAction` (`CRITICAL`):**
   - [src/app/dev/phonepe-mock/page.tsx](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/app/dev/phonepe-mock/page.tsx) and [src/lib/actions/phonepe-mock-actions.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/actions/phonepe-mock-actions.ts) have **no `NODE_ENV !== "production"` or `isMock` check**.
   - `simulatePhonePeAction` accepts `callbackUrl`, `redirectUrl`, `purpose`, `merchantTransactionId`, `merchantSubscriptionId`, `amount`, and `outcome` directly from `FormData`, signs the payload with `getPhonePeConfig().saltKey` (which in production is the real secret!), `fetch()`es the attacker-supplied `callbackUrl` (**SSRF**), and calls `redirect(redirectUrl)` (**Open Redirect**).
   - **Impact:** Complete bypass of payment and subscription billing in production + SSRF + Open Redirect.
2. **Untrusted URLs in `Product.images` (`MEDIUM`):**
   - `parseImages` in [product-actions.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/actions/product-actions.ts#L14-L20) does not validate URL protocols (`https://` / `http://`). A merchant (or future staff user) can save `javascript:...` or `data:text/html,...` into `images`, which [ProductImage](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/components/storefront/product-image.tsx) and [ProductGallery](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/components/storefront/product-gallery.tsx) pass directly to `<img src={src}>`. (`themeSchema.logoUrl` uses `z.string().url()`, which still permits `javascript:` or `ftp:` unless restricted to `https:`/`http:`).
3. **Domain Verification SSRF / Abuse (`LOW`):**
   - `verifyDomainAction` resolves `_shopit-verify.<domain>` via Node DNS. Needs rate limiting per store and validation blocking internal/reserved domains (`localhost`, `*.shopit.in`, IP literals).

### 5. Payment Verification & Webhook Security

1. **Order Webhook Not Idempotent & Not Transactional (`HIGH`):**
   - [src/app/api/webhooks/phonepe/order/route.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/app/api/webhooks/phonepe/order/route.ts#L41-L60) updates `Payment`, `Order`, and decrements `Product`/`ProductVariant` inventory with **no check whether `payment.status === "SUCCESS"` or `order.status === "PAID"` already**, and **no `$transaction`**.
   - Replaying the same valid webhook payload decrements inventory repeatedly.
   - `Payment.amountInPaise` is not cross-checked against the webhook payload's `amount` field (indeed `OrderWebhookData` doesn't even read `amount`).
2. **Subscription Webhook Resets Period on Replay (`MEDIUM`):**
   - [src/app/api/webhooks/phonepe/subscription/route.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/app/api/webhooks/phonepe/subscription/route.ts#L44-L75) checks `merchantSubscriptionId` (`sub_<id>`) and updates `currentPeriodEnd = now + 30 days` on every `COMPLETED` webhook without checking if `merchantTransactionId` was already processed (`SUCCESS`), nor validating `amount` against the plan price.
3. **Weak Checksum Verification & Hardcoded Fallback Secret (`HIGH`):**
   - [src/lib/phonepe/config.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/phonepe/config.ts#L3): `saltKey = process.env.PHONEPE_SALT_KEY || "mock-salt-key-do-not-use-in-prod"`. If `PHONEPE_MERCHANT_ID` is set in production while `PHONEPE_SALT_KEY` is missing, webhook signature verification silently accepts payloads signed with the hardcoded public string!
   - [src/lib/phonepe/checksum.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/phonepe/checksum.ts#L21-L25): `verifyChecksum` uses `===` (non-constant-time comparison) and ignores the `saltIndex` parsed from `receivedChecksum.split("###")`.
   - [src/lib/phonepe/client.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/phonepe/client.ts#L33): `postToPhonePe` calls `buildChecksum(base64Payload, saltKey, saltIndex)` omitting `path`, contradicting PhonePe's `/pg/v1/pay` spec (`sha256(base64 + "/pg/v1/pay" + saltKey)`).
4. **Malicious/Malformed Webhook Body Crashes (`LOW`):**
   - Both webhook routes call `await request.json()` without `try/catch` and `decodeWebhookPayload` (`JSON.parse(Buffer.from(...))`) without `try/catch`, returning 500 instead of 400 on malformed payloads.
5. **No Inventory Reservation / Atomic Stock Decrement (`HIGH`):**
   - `checkoutAction` clamps quantity to `availableInventory` without locking/reserving inventory, and the webhook uses `decrement: item.quantity` without checking `inventory >= item.quantity`, allowing inventory to go negative under concurrent checkouts.

### 6. Credential Encryption (BYO Keys)

- **Current state:** No per-merchant integration credentials exist yet (`PhonePe` uses global `.env`).
- **Required for Phase 1 (`INT-06`):** Before storing Razorpay/PhonePe/Cashfree/Delhivery/Shiprocket/SMTP/MSG91/WhatsApp keys in `MerchantIntegration`, implement a dedicated `crypto.ts` helper using **AES-256-GCM** with:
  - A 32-byte master key from `INTEGRATION_ENCRYPTION_KEY` (versioned key ID support for rotation).
  - Fresh 12-byte random IV (`crypto.randomBytes(12)`) per encryption + authenticated `authTag` + AAD binding (`storeId:provider`) so ciphertext cannot be transplanted across stores!
  - Strict DTO projection in DAL/UI: never serialize decrypted secrets to Client Components or API responses; return only masked last-4 hints (`****1234`).

### 7. Subscription Feature Gating

- **Current state:** **Completely unenforced (`0%`).**
  - A store on `Basic` (or with **no subscription at all** in `DRAFT`) can create unlimited products, add custom domains, and receive storefront orders.
  - `subscribeToPlanAction` ([billing-actions.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/actions/billing-actions.ts#L16-L20)) unconditionally upserts `status: "PENDING"`, which temporarily breaks an existing `ACTIVE` store's subscription status if the merchant abandons a plan-change checkout.
- **Required:** Implement `assertEntitlement(storeId, featureOrLimit)` in `src/lib/dal.ts` reading `Plan.entitlements` JSON from DB, checking `TRIALING` / `ACTIVE` / 7-day `PAST_DUE` grace window.

### 8. HTTP Security Headers & Configuration

- [next.config.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/next.config.ts) is empty. Missing `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, and `Content-Security-Policy` (note CSP must accommodate dynamic per-merchant pixel/analytics scripts once `MAR-06` is built, plus Razorpay/Cashfree checkout frames).
- No `/api/health` endpoint for uptime monitoring.
