# 07 — Comprehensive Testing Strategy

**Current State:** 0 automated tests exist.  
**Target State:** Full automated testing pyramid (**Vitest** for unit + integration, **Playwright** for E2E + security + accessibility, **k6** for performance/load) integrated into CI so no phase can be signed off merely because `tsc` or `next build` passes.

---

## 1. Tooling & Test Environments

| Layer | Tooling | Database / External Dependencies |
|---|---|---|
| **Unit Tests** | `vitest` | Pure functions, mocked repositories (`vi.fn()`) — runs in `< 5s` |
| **Integration Tests** | `vitest` + ephemeral PostgreSQL & Redis (Docker Compose test stack) | Real Prisma 7 queries, `$transaction` concurrency tests, real Redis rate-limiter/BullMQ jobs, HTTP Route Handler tests |
| **Adapter Contract Tests** | `vitest` | Shared contract suite run against `Mock` + sandbox/recorded HTTP fixtures (`msw` or staging sandboxes) for Razorpay, PhonePe v2, Cashfree, Delhivery, Shiprocket, SMTP, MSG91, WhatsApp |
| **E2E, Security & A11y** | `@playwright/test` + `@axe-core/playwright` | Full Next.js + Postgres + Redis + BullMQ worker running locally with Mock provider adapters |
| **Performance / Load** | `k6` | Staging VPS / identical Docker resource profile |

---

## 2. Unit Test Suite (`UT-*`)

| Test ID | Target Module | Scenario & Expected Result | Priority |
|---|---|---|---|
| `UT-01` | `crypto.ts` | AES-256-GCM round-trip encrypt/decrypt; tampering with ciphertext, IV, authTag, or AAD (`storeId`) throws error. | P0 |
| `UT-02` | `rbac.ts` | Every role (`OWNER`, `MANAGER`, `ORDER_STAFF`, `CATALOG_STAFF`) tested against all capabilities in PRD Sec 3.1 (e.g., `ORDER_STAFF` cannot refund or view integration secrets). | P0 |
| `UT-03` | `entitlements.ts` | Plan limits (`maxProducts`, `maxStaff`, `customDomain`, `removeBranding`, `bulkCsv`) enforced for `TRIALING`, `ACTIVE`, `PAST_DUE` (within 7d grace vs expired), and `CANCELLED`. | P0 |
| `UT-04` | `gst/calculator.ts` | Intra-state (`CGST + SGST` 50/50 split) vs inter-state (`IGST`), tax-inclusive vs tax-exclusive pricing, paise rounding consistency, composition scheme / non-GSTIN (`0` tax Bill of Supply), shipping tax split. | P0 |
| `UT-05` | `discounts/evaluator.ts` | `PERCENT` with `maxDiscountInPaise` cap, `FIXED` capped at subtotal, `FREE_SHIPPING`, `BXGY`, min order, expired/inactive, usage limit, first-order-only, specific rejection error messages (`MAR-01`). | P0 |
| `UT-06` | `gstin.ts` | Valid 15-char Indian GSTIN checksum passes & extracts 2-digit state code; invalid length/checksum fails. | P1 |
| `UT-07` | `money.ts` & URL validator | `rupeesToPaise(19.99) === 1999`; `isSafeHttpUrl` rejects `javascript:`, `data:`, `file:`, RFC1918 SSRF hosts. | P0 |
| `UT-08` | `catalog/matrix.ts` | 3-option cartesian generator produces deterministic canonical `optionKey` and caps options at 3. | P1 |

---

## 3. Integration & Concurrency Tests (`IT-*`)

| Test ID | Scenario | Preconditions | Steps | Expected Result | Priority |
|---|---|---|---|---|---|
| `IT-01` | **Webhook Replay Idempotency** | `Order` in `PENDING_PAYMENT` with `StockReservation(qty=2)` | POST identical signed payment webhook payload twice to `/api/webhooks/payments/razorpay/[storeId]` | 1st returns `200`, marks `CONFIRMED`, decrements inventory by 2. 2nd returns `200 { deduplicated: true }`, inventory stays unchanged. | P0 |
| `IT-02` | **Concurrent Last-Unit Checkout (`SHO-10`)** | Product variant `inventory = 1` | Fire 5 parallel `checkoutAction` calls simultaneously via `Promise.all` | Exactly **1** succeeds (`PENDING_PAYMENT` + `StockReservation`); 4 fail cleanly with `"Out of stock"`; DB `inventory` never goes `< 0`. | P0 |
| `IT-03` | **Reservation Expiry Release** | `StockReservation` with `expiresAt = now - 1s` | Run reservation expiry BullMQ worker handler | Reservation transitions to `RELEASED`, stock becomes purchasable again. | P0 |
| `IT-04` | **Webhook Signature & Amount Tampering** | Valid `Payment` for ₹500 (`50000`) | 1) Send webhook with bad HMAC signature; 2) Send valid signature with `amount: 100` | 1) Returns `400/401`; 2) Logs anomaly/alert and refuses to confirm order. | P0 |
| `IT-05` | **Atomic GST `InvoiceSequence`** | Store with `TaxSettings` | Run 20 concurrent invoice generation calls in `Promise.all` | 20 invoices created with contiguous sequential numbers (`INV/2026-27/0001`..`0020`), zero gaps or unique-key errors. | P0 |
| `IT-06` | **Payment Adapter Contract Suite** | Mock + Sandbox config | Run shared contract test (`createOrder`, `verifyPayment`, `handleWebhook`, `refund`, `fetchStatus`, `testConnection`) against Razorpay, PhonePe v2, Cashfree, Mock | All 4 adapters satisfy identical input/output & error contracts. | P0 |
| `IT-07` | **Shipping Adapter Contract Suite** | Mock + Staging config | Run shared contract test (`checkServiceability`, `getRates`, `createShipment`, `generateLabel`, `schedulePickup`, `track`, `cancel`, `createReturn`) against Delhivery, Shiprocket, Self-ship | All 3 adapters pass contract assertions. | P1 |
| `IT-08` | **Rate Limiter & Staff Revocation** | Active `StoreMember` (`MANAGER`) | Revoke member via `removeStaffAction`, then invoke `createProductAction` with revoked user's existing JWT | Action fails with `403` / `401` immediately (`sessionVersion` mismatch). | P0 |

---

## 4. End-to-End Workflows (`E2E-*` via Playwright)

Every workflow below runs automatically in CI against a seeded local server with Mock payment/shipping/messaging adapters:

| Test ID | Workflow | Key Assertions | Priority |
|---|---|---|---|
| `E2E-01` | **Merchant Registration & Email/OTP Verification** | Duplicate email/phone rejected; terms checkbox required; 14-day trial created; go-live blocked until verified. | P0 |
| `E2E-02` | **Merchant Login, Lockout & Password Reset** | Valid login reaches `/dashboard`; 5 wrong passwords trigger 15-min lockout message; reset token restores access. | P0 |
| `E2E-03` | **Onboarding Wizard & Store Creation** | Live subdomain availability (`<300ms`, reserved words blocked), GSTIN validation, sample products load/remove, readiness score reaches 100%, store goes `ACTIVE`. | P0 |
| `E2E-04` | **Storefront Customization & Template Switching** | Switch template + card style + sections in live preview; Draft doesn't affect live site until Publish; `"Powered by Shopit"` hidden on Growth/Pro. | P1 |
| `E2E-05` | **Product & 3-Option Variant Matrix Creation** | Create `Size × Color` variants with independent SKUs/prices/stock; edit product preserves existing `ProductVariant.id`s. | P0 |
| `E2E-06` | **Inventory Update & Out-of-Stock Behavior** | Low-stock threshold triggers alert; setting stock to 0 disables unavailable variant selection on storefront. | P0 |
| `E2E-07` | **Customer Browsing, Search, Filters & Wishlist** | Search (`q`), category, price range, custom field `SELECT` filters reflect in URL; wishlist toggles and persists. | P1 |
| `E2E-08` | **Cart & Coupon Validation** | Add/update/remove cart items; expired/below-min coupon shows exact reason; valid coupon updates breakdown. | P0 |
| `E2E-09` | **Checkout & Payment Success (Prepaid + COD)** | Phone-first checkout -> pincode autofill & serviceability -> prepaid mock success -> confirmation page live-updates to `CONFIRMED` + stock decremented + GST invoice PDF downloadable. | P0 |
| `E2E-10` | **Checkout Payment Failure & Cart Retention** | Mock payment failure keeps cart intact, releases stock reservation, allows retry without re-adding items. | P0 |
| `E2E-11` | **Order Management & 1-Click Shipping** | Dashboard orders tabs/search -> open order -> 1-click ship (Mock Delhivery/Shiprocket) -> AWB + label generated -> status `READY_TO_SHIP` -> tracking webhook moves to `DELIVERED`. | P0 |
| `E2E-12` | **Returns, Cancellation & Refunds + Credit Note** | Shopper/merchant cancel or return -> reverse pickup -> refund issued -> `CreditNote` generated linked to original `Invoice`. | P0 |
| `E2E-13` | **SaaS Subscription Upgrade, Downgrade & Dunning** | Trial -> Razorpay Mock subscription activation -> upgrade proration -> downgrade blocked when product count exceeds Starter -> failed renewal enters 7d grace then closes storefront. | P0 |
| `E2E-14` | **Staff Invitations & Role Restrictions** | Owner invites `ORDER_STAFF` & `CATALOG_STAFF` -> invite accepted -> `ORDER_STAFF` can ship orders but receives 403/hidden UI on billing, integrations, and product edits. | P0 |
| `E2E-15` | **Custom Domain Setup & Primary Redirect** | Normalize `https://shop.test/` -> `shop.test`; verify DNS check UI; Caddy `/api/internal/domain-allowed` returns `200` for verified domain and `404` for unverified. | P0 |
| `E2E-16` | **Abandoned Cart & Notifications** | Enter phone/email at checkout and abandon -> job queues notification -> recovery link restores cart. | P1 |
| `E2E-17` | **Super-Admin Panel & Impersonation** | Admin logs in with 2FA; merchant JWT rejected on `/admin`; read-only impersonation logs session and masks `MerchantIntegration` secrets. | P0 |
| `E2E-18` | **Accessibility (`axe-core`)** | Marketing, Pricing, Dashboard Overview, Products, Storefront Home, Product Detail, and Checkout pass WCAG 2.1 AA with 0 serious/critical violations. | P1 |

---

## 5. Multi-Tenant Security & Abuse Tests (`SEC-*` / `NEG-*`)

Two isolated tenants seeded: **Merchant A (`Store A`, `store-a`)** and **Merchant B (`Store B`, `store-b`)**.

| Test ID | Attack / Abuse Scenario | Steps | Expected Result | Priority |
|---|---|---|---|---|
| `SEC-01` | **Cross-Tenant Server Action Mutation** | Logged in as Merchant A, invoke `updateProductAction`, `deleteProductAction`, `updateOrderStatusAction`, `createCategoryAction`, `saveIntegrationAction` passing `storeB.id` or `storeB.productId` | Every call returns `403`/`404` and zero DB rows in Store B change. | P0 |
| `SEC-02` | **Cross-Tenant `categoryId` IDOR** | Logged in as Merchant A, submit `createProductAction(storeA.id)` with `categoryId = storeB_category.id` | Rejected with validation error; product is NOT linked to Store B's category. | P0 |
| `SEC-03` | **Cross-Tenant Cart Cookie Tampering** | On Store A storefront, inject `storeB_product.id` into cart cookie/API | `/cart` and `checkoutAction` ignore/reject foreign `productId`; Store B product data never renders. | P0 |
| `SEC-04` | **Unverified Custom Domain & `DRAFT` Store Access** | Set `Domain(hostname="evil.test", status="PENDING")` on Store A; set Store B `status="DRAFT"` | Host `evil.test` returns 404 (and `/api/internal/domain-allowed` returns 404); Store B storefront & checkout return 404. | P0 |
| `SEC-05` | **Production Mock Endpoint Block** | Boot app with `NODE_ENV=production` and request `/dev/phonepe-mock` or invoke `simulatePhonePeAction` | HTTP 404 / Forbidden error; zero webhooks triggered. | P0 |
| `SEC-06` | **Shopper Session Cross-Store Isolation** | Log in as Shopper on Store A; present Store A shopper cookie on Store B | Store B treats user as unauthenticated guest; Store A addresses/orders invisible. | P0 |
| `SEC-07` | **Merchant JWT on Super-Admin** | Present valid Merchant JWT cookie to `admin.localhost/admin/merchants` | Rejected with 401/403 redirect to admin login. | P0 |
| `NEG-01` | **XSS URLs, Oversized Uploads, Bad Domains** | Submit `javascript:alert(1)` as image URL, 15 MB binary disguised as `.jpg`, and `127.0.0.1` as custom domain | All rejected at validation layer with clean error messages. | P0 |

---

## 6. Performance & Load Testing Plan (`PERF-*`)

- **Tool:** `k6` running against staging VPS (8 vCPU / 16 GB or matched container).
- **Scenarios:**
  1. `PERF-01` **Storefront Browse & Filter Spike:** 200 concurrent virtual users (VUs) hitting storefront home, category filters, and product pages over 5 min. **Pass criteria:** p95 TTFB `< 600 ms` (cached), error rate `< 0.1%`, Redis cache hit ratio `> 95%`.
  2. `PERF-02` **Concurrent Checkout Burst:** 50 VUs checking out simultaneously across 10 stores (including contention on same low-stock SKUs). **Pass criteria:** p95 checkout initiation `< 1.2s`, 0 negative inventory rows, 0 duplicate order numbers.
  3. `PERF-03` **Large Catalog Search & Admin Orders:** Store seeded with 10,000 products & 10,000 orders. **Pass criteria:** Admin product search `< 500 ms` (`CAT-12`), paginated orders tabs `< 1s` (`ORD-01`).

---

## 7. Phase Gate Definition (Definition of Done)

No implementation phase may be marked complete until **100% of the following pass**:
1. `npm run lint` -> 0 errors.
2. `npx tsc --noEmit` -> 0 errors.
3. `npx prisma validate` & migration replay on clean DB -> 0 errors.
4. All unit + integration + security (`SEC-*`) tests for the phase + prior regression suite -> 100% pass (0 skipped/relaxed assertions).
5. Playwright E2E suite for current + prior critical flows -> 100% pass with 0 console/page errors.
6. Manual security & tenant-isolation diff review completed.
