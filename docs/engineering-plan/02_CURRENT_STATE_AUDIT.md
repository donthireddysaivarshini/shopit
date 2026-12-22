# 02 — Current State Audit (Verified Against Source Code)

**Audit Date:** 2026-12-20  
**Target Codebase:** `c:\Users\dsaiv\OneDrive\Documents\Desktop\personal\shopit\Shopit\Shopit\`  
**Baseline Stack:** Next.js `16.2.10` (App Router), React `19.2.4`, TypeScript `5` (`strict: true`), Tailwind CSS `4`, Prisma `7.8.0` (`@prisma/adapter-pg`), Auth.js `5.0.0-beta.31`, Zod `4.4.3`, Recharts `3.9.2`.

> **Verification Note:** Every finding in this document was re-verified by opening the exact source files. Running `tsc --noEmit` and `npm run lint` failed on this Windows host only because `node_modules/.bin` contains POSIX symlinks from the macOS archive (`tsc`/`eslint` `.cmd` shims are absent — `npm install` has not been executed on Windows).

---

## 1. Repository & Runtime Inventory

- **Config & Tooling:** `package.json`, `next.config.ts` (empty config), `tsconfig.json` (`strict: true`), `eslint.config.mjs`, `prisma.config.ts`, `prisma/schema.prisma` (345 lines), `prisma/seed.ts` (323 lines), 6 SQL migrations in `prisma/migrations/`.
- **Installed-but-unused dependencies:** `react-hook-form` (`^7.82.0`) and `@hookform/resolvers` (`^5.4.0`) are in `package.json` but imported nowhere in `src/`.
- **Missing test infrastructure:** Zero test files (`*.test.*`, `*.spec.*`) and no test runner (Vitest/Jest/Playwright) installed.
- **Missing static assets referenced in seed:** `prisma/seed.ts` sets `previewImageUrl: "/templates/minimal.svg"` (and `classic`, `bold`, `fashion`, `food`, `electronics`), **none of which exist in `public/`**.
- **Environment variables (`.env` keys observed):** `DATABASE_URL`, `NEXTAUTH_SECRET`, `NEXTAUTH_URL`, `NEXT_PUBLIC_ROOT_DOMAIN`, `PHONEPE_ENV`, `PHONEPE_MERCHANT_ID`, `PHONEPE_SALT_KEY`, `PHONEPE_SALT_INDEX`, `PHONEPE_BASE_URL`. *(Note: Auth.js v5 prefers `AUTH_SECRET`/`AUTH_URL`, though `NEXTAUTH_*` aliases are supported in beta.31).*

---

## 2. Re-Verification of Prior Audit Findings

| Prior Finding | Re-Verification Verdict | Exact Code Location & Evidence | Revised Severity |
|---|---|---|---|
| **PhonePe mock exposed in production** | **CONFIRMED — CRITICAL** | [src/app/dev/phonepe-mock/page.tsx](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/app/dev/phonepe-mock/page.tsx) and [src/lib/actions/phonepe-mock-actions.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/actions/phonepe-mock-actions.ts#L12-L46) have **zero** `NODE_ENV` or `isMock` check. `simulatePhonePeAction` signs `formData` fields (`merchantTransactionId`, `merchantSubscriptionId`, `amount`, `outcome`) using the server's live `PHONEPE_SALT_KEY` via `buildMockWebhookCall`, `fetch()`es arbitrary `callbackUrl` (SSRF), and calls `redirect(redirectUrl)` (Open Redirect). | **CRITICAL** (Confirmed) |
| **Unverified custom-domain routing** | **CONFIRMED — HIGH** | [src/lib/store-resolution.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/store-resolution.ts#L14-L20) queries `{ customDomain: value }` without `domainStatus: "VERIFIED"`. Any `PENDING`/`FAILED` domain pointing to the server resolves the tenant's store. | **HIGH** (Confirmed) |
| **DRAFT stores publicly accessible & purchasable** | **CONFIRMED — HIGH** | [src/app/storefront/[subdomain]/layout.tsx](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/app/storefront/[subdomain]/layout.tsx#L16) only blocks `store.status === "SUSPENDED"`. [checkoutAction](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/actions/checkout-actions.ts#L15-L130) never checks `store.status` at all—orders can even be created against `DRAFT` or `SUSPENDED` stores! | **HIGH** (Upgraded: checkout doesn't even block `SUSPENDED`) |
| **Cross-tenant `categoryId` IDOR** | **CONFIRMED — HIGH** | [product-actions.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/actions/product-actions.ts#L78) (`createProductAction`) and [L130](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/actions/product-actions.ts#L130) (`updateProductAction`) persist `categoryId` from `FormData` without checking `category.storeId === storeId`. | **HIGH** (Confirmed) |
| **Cart query missing tenant isolation** | **CONFIRMED — HIGH** | [src/app/storefront/[subdomain]/cart/page.tsx](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/app/storefront/[subdomain]/cart/page.tsx#L17-L20) queries `prisma.product.findMany({ where: { id: { in: ... } } })` without `storeId: store.id` or `isActive: true`. Manipulating the unsigned JSON cookie `shopit_cart_<storeId>` leaks product names, images, and prices from other stores. | **HIGH** (Confirmed) |
| **Webhook replay & idempotency** | **CONFIRMED — HIGH** | [api/webhooks/phonepe/order/route.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/app/api/webhooks/phonepe/order/route.ts#L32-L63) lacks idempotency and `$transaction`: replaying a `COMPLETED` webhook repeatedly decrements `Product`/`ProductVariant` inventory. [api/webhooks/phonepe/subscription/route.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/app/api/webhooks/phonepe/subscription/route.ts#L62-L75) resets `currentPeriodEnd = now + 30 days` on every replay and doesn't validate `amount`. | **HIGH** (Confirmed) |
| **Inventory overselling & no reservation** | **CONFIRMED — HIGH** | [checkout-actions.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/actions/checkout-actions.ts#L49-L51) checks `Math.min(item.quantity, availableInventory)` without locking/reserving; order webhook runs `decrement: item.quantity` with no `inventory >= item.quantity` guard, allowing negative inventory. | **HIGH** (Confirmed) |
| **PhonePe checksum & secret config** | **CONFIRMED — HIGH** | [config.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/phonepe/config.ts#L3) falls back to `"mock-salt-key-do-not-use-in-prod"`; [checksum.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/phonepe/checksum.ts#L21-L25) uses `===` and ignores `index`; [client.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/phonepe/client.ts#L33) omits `path` in `buildChecksum` for `/pg/v1/pay`. Also PhonePe Standard Checkout v2 now uses OAuth + Basic Auth webhooks, not v1 salt checksums. | **HIGH** (Confirmed) |
| **Missing rate limiting** | **CONFIRMED — MEDIUM** | Zero rate limiting across `auth-actions.ts`, `checkout-actions.ts`, `review-actions.ts`, `domain-actions.ts`, and `/api/webhooks/*`. | **MEDIUM** (Confirmed) |
| **Missing entitlement enforcement** | **CONFIRMED — MEDIUM** | `Plan.features` is an informational `string[]`; zero limit or feature checks exist anywhere (`createProductAction`, `setCustomDomainAction`, footer badge). Plus [billing-actions.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/actions/billing-actions.ts#L16-L20) overwrites an `ACTIVE` subscription to `PENDING` before payment succeeds. | **MEDIUM-HIGH** |
| **Missing staff roles & permissions** | **CONFIRMED — MEDIUM** | `Store.ownerId` is the only ownership field; `requireStoreOwnership` in [dal.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/dal.ts#L15-L25) returns `notFound()` (404). No `StoreMember` or RBAC matrix exists. | **MEDIUM** (Confirmed) |
| **Unsafe product/logo image URLs** | **CONFIRMED — MEDIUM** | `parseImages` in [product-actions.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/actions/product-actions.ts#L14-L20) accepts arbitrary strings (including `javascript:`) rendered in `<img src={src}>`. `themeSchema.logoUrl` uses `z.string().url()` without restricting scheme to `http:`/`https:`. | **MEDIUM** (Confirmed) |
| **Missing security headers** | **CONFIRMED — LOW** | [next.config.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/next.config.ts) defines no headers (`HSTS`, `CSP`, `X-Content-Type-Options`, `Referrer-Policy`). | **LOW** (Confirmed) |
| **Product deletion FK issue** | **CONFIRMED — MEDIUM** | `OrderItem.productId` has `onDelete: Restrict` in `schema.prisma` line 308. Deleting any ordered product triggers an unhandled Prisma `P2003` error in [deleteProductAction](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/actions/product-actions.ts#L164-L168). | **MEDIUM** (Confirmed) |
| **Flat `ProductVariant` structure** | **CONFIRMED — HIGH (Functional)** | `ProductVariant` (`schema.prisma` lines 224-237) only supports single `(optionName, optionValue)` rows. Also [updateProductAction](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/actions/product-actions.ts#L153-L156) deletes and recreates all `ProductVariant` rows on every save, breaking active cart cookies. | **HIGH** (Product blocker) |

---

## 3. Additional Issues Discovered During Re-Verification

1. **Zero-Rupee Order & Pre-Payment Cart Wipe (`checkout-actions.ts`):**
   - [checkoutAction](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/actions/checkout-actions.ts#L81-L128) calls `clearCart(storeId)` **before** redirecting to PhonePe, so any abandoned or failed payment empties the shopper's cart.
   - If a 100% discount coupon yields `totalInPaise === 0`, it still attempts to initiate a ₹0 payment gateway redirect instead of confirming the order directly.
   - `checkoutAction` does **not** verify `product.isActive === true` when loading cart items (`where: { id: { in: ... }, storeId }`), allowing hidden/deactivated products already in a cart cookie to be ordered.
2. **Checkout Unchecked `orderNumber` Collisions (`checkout-actions.ts` line 12):**
   - `SO-${Date.now().toString(36).toUpperCase()}` collides if two orders across *any* stores are created in the same millisecond (because `Order.orderNumber` is globally `@unique`).
3. **Unauthenticated Review Cross-Tenant Write (`review-actions.ts`):**
   - [submitReviewAction](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/actions/review-actions.ts#L8-L31) takes `productId` and `subdomainParam` without verifying that `productId` belongs to the store for `subdomainParam` or that the product is active.
4. **Silent Failure / Missing Error Handling in Actions & Webhooks:**
   - `updateOrderStatusAction` ([order-actions.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/actions/order-actions.ts)), `verifyDomainAction` ([domain-actions.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/actions/domain-actions.ts)), and `subscribeToPlanAction` ([billing-actions.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/src/lib/actions/billing-actions.ts)) return `void` and fail silently or crash with unhandled exceptions.
   - Webhook handlers lack `try/catch` around `request.json()` and `Buffer.from(..., "base64")` + `JSON.parse`.
5. **No Template Switcher After Store Creation (`customize/page.tsx`):**
   - `customize/page.tsx` only edits `theme` and `productCardStyle`; there is no UI or action to change `Store.templateId` post-creation (`STF-01` partial).
6. **Cart Quantity Selector Hard-Capped at 10 (`add-to-cart-form.tsx`, `cart-quantity-form.tsx`):**
   - Both components limit dropdown `<option>`s to `Math.min(maxQuantity, 10)`, while `addToCartAction` itself accepts any unbounded `Number(formData.get("quantity"))` (including `Infinity`, floats, or `NaN` coerced via `|| 1`, and `setCartItemQuantityAction` allows negative quantities to delete or floats like `1.5`).
7. **Cross-Request Memory Bottlenecks (`product-discovery.ts`, `analytics.ts`):**
   - `filterByCustomFields` loads every active product for a store into JS memory to filter JSON `SELECT` fields; `getLowStockProducts` loads every active product + all variants into JS memory. Neither uses pagination.
8. **12-File Storefront Template Duplication:**
   - All 6 `ProductDetail.tsx` and 6 `Home.tsx` files copy-paste identical business logic (`computeRatingStats`, `VariantSelector`/`AddToCartForm`, `ReviewList`/`ReviewForm`, `RelatedProducts`, `FilterBar`) across `src/components/storefront/templates/*`.

---

## 4. Verified End-to-End Flow Health

| Workflow | Status | Notes |
|---|---|---|
| Merchant Signup / Login (`email+password`) | **Working (Basic)** | `SignupForm` -> `signupAction` -> `bcrypt` -> `Auth.js` JWT. No verification, OTP, reset, or rate limit. |
| Store Creation & Overview Checklist | **Working (Basic)** | `CreateStoreForm` -> `createStoreAction` -> `Store` (`DRAFT`). No onboarding wizard or explicit Go-Live gate. |
| Product + Flat Variant + Custom Field CRUD | **Working (with bugs)** | Works end-to-end, but flat variants only, `categoryId` unverified, variant IDs churn on edit, ordered products cannot be deleted. |
| Theme & Card Style Customization | **Working (Basic)** | Persists `Store.theme` and `Store.productCardStyle`; no live preview, no template switcher, no sections. |
| Storefront Browsing, Filter, Sort, Wishlist, Reviews | **Working (Basic)** | URL-driven filters work; `FilterBar` + `ProductGrid` + `ProductGallery` + `ReviewForm` wired to DB/cookies. |
| Cart -> Checkout -> Mock PhonePe -> Order -> Analytics | **Working (Local Mock Only)** | End-to-end loop verified in code; **unsafe for production** due to mock exposure, missing idempotency, missing stock reservation, and broken live PhonePe checksum. |
| Custom Domain Verification | **Partial** | TXT check via `dns/promises` works; no CNAME/A check, no SSL, and unverified domains leak into routing. |
| Subscription Billing & Renewal | **Mock Only / Broken for Live** | Uses PhonePe Autopay mock + manual CLI script `scripts/run-subscription-executions.ts`; PRD mandates Razorpay Subscriptions. |
