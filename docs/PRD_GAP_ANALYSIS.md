# Shopit — PRD Gap Analysis

Every requirement from the **Shopit Phase 1 Requirements Document (v1.0)** is classified below based on direct inspection of the codebase (schema, server actions, route handlers, libraries, and UI):

- **EXISTING:** Fully implemented end-to-end (DB + backend + frontend) and matches PRD acceptance criteria.
- **PARTIAL:** Present in some form, but missing required PRD functionality, gating, validation, or full-stack wiring.
- **MISSING:** Not implemented in DB, backend, or frontend.
- **BROKEN:** Present in the codebase, but fails correctness, security, or production readiness against real providers/concurrency.

---

## Summary Scorecard

| Module | Total | EXISTING | PARTIAL | BROKEN | MISSING |
|---|---:|---:|---:|---:|---:|
| 5. Marketing & Auth (`MKT`, `AUTH`) | 9 | 0 | 4 | 0 | 5 |
| 6. Onboarding Wizard (`ONB`) | 8 | 0 | 2 | 0 | 6 |
| 7. Subscriptions & Billing (`BIL`) | 9 | 0 | 1 | 1 | 7 |
| 8.1 Integrations Hub (`INT`) | 8 | 0 | 0 | 0 | 8 |
| 8.2 Payment Gateways (`PAY`) | 5 | 0 | 0 | 1 | 4 |
| 8.3 Shipping (`SHP`) | 4 | 0 | 0 | 0 | 4 |
| 8.4 Messaging (`MSG`) | 3 | 0 | 0 | 0 | 3 |
| 9. Catalog Management (`CAT`) | 12 | 1 | 4 | 1 | 6 |
| 10. Storefront & Themes (`STF`) | 13 | 0 | 4 | 0 | 9 |
| 11. Custom Domains & SSL (`DOM`) | 8 | 0 | 1 | 2 | 5 |
| 12. Shopper & Checkout (`SHO`) | 10 | 0 | 4 | 0 | 6 |
| 13. Orders & Fulfilment (`ORD`) | 11 | 0 | 2 | 0 | 9 |
| 14. GST Invoicing (`GST`) | 7 | 0 | 0 | 0 | 7 |
| 15. Marketing & Growth (`MAR`) | 8 | 0 | 1 | 0 | 7 |
| 16. Notifications (`NOT`) | 5 | 0 | 0 | 0 | 5 |
| 17. Analytics & Staff (`ANA`, `STA`) | 8 | 0 | 3 | 0 | 5 |
| 18. Super-Admin Panel (`ADM`) | 11 | 0 | 0 | 0 | 11 |
| 19. UI/UX (`UX`) | 9 | 0 | 2 | 0 | 7 |
| **Total** | **148** | **1** | **28** | **5** | **114** |

---

## Section 5 — Marketing Site & Merchant Signup

| ID | Priority | Status | Codebase Reality & Gaps |
|---|---|---|---|
| `MKT-01` | Must | **PARTIAL** | `src/app/page.tsx` has hero, template cards, pricing cards, and footer, but lacks 0%-commission/BYO-gateway/1-click-shipping value props, testimonials, FAQ, and legal links. |
| `MKT-02` | Must | **PARTIAL** | `src/app/page.tsx` renders `Plan` rows from DB, but lacks a dedicated `/pricing` page, monthly/yearly toggle, 3-plan comparison table, and Starter/Growth/Pro seeded plans (`basic`/`pro` only). |
| `MKT-03` | Should | **MISSING** | Template cards on `/` are static text cards (`previewImageUrl` `/templates/*.svg` files do not exist in `public/`); no live demo storefront links per template. |
| `MKT-04` | Must | **MISSING** | No `/terms`, `/privacy`, `/refund-policy`, `/acceptable-use`, or `/contact` pages. |
| `AUTH-01` | Must | **PARTIAL** | `signupAction` (`src/lib/actions/auth-actions.ts`) + `SignupForm` support name, email, password (8+ chars). Missing mobile number, mobile OTP signup, and Terms acceptance checkbox. |
| `AUTH-02` | Must | **MISSING** | `User.emailVerified` exists in schema but no verification email, mobile OTP, cooldown, or go-live gate exists (`DRAFT` stores are even reachable today). |
| `AUTH-03` | Must | **PARTIAL** | `loginAction` + `src/lib/auth.ts` implement email+password login. Missing mobile OTP login, "Remember me", forgot-password reset flow, and 5-attempt / 15-min lockout. |
| `AUTH-04` | Could | **MISSING** | Only `Credentials` provider configured in `src/lib/auth.ts`; no Google OAuth provider. |
| `AUTH-05` | Should | **PARTIAL** | A `User` can own multiple stores via `/dashboard` (`src/app/dashboard/page.tsx`), but there is no top-bar store switcher and no multi-user `StoreMember` role membership. |

---

## Section 6 — Merchant Onboarding Wizard

| ID | Priority | Status | Codebase Reality & Gaps |
|---|---|---|---|
| `ONB-01` | Must | **MISSING** | `/dashboard/stores/new` (`CreateStoreForm`) is a single 3-field form (name, subdomain, template); no 8-step wizard, progress bar, or autosave. |
| `ONB-02` | Must | **PARTIAL** | `createStoreAction` validates `slugify`, `length >= 3`, `isReservedSubdomain`, and uniqueness on submit. Missing `< 300ms` live availability API, suggestions, and `api`/`mail` check works only on submit. |
| `ONB-03` | Must | **MISSING** | No business/tax profile model (`GSTIN`, `PAN`, legal name) or GSTIN checksum validator. |
| `ONB-04` | Should | **MISSING** | Sample data exists only in `prisma/seed.ts` for the demo store; no one-click category-based sample product loader/remover for new merchants. |
| `ONB-05` | Must | **PARTIAL** | `src/app/dashboard/stores/[storeId]/page.tsx` shows a 2-item checklist (`>= 1 product`, `ACTIVE subscription`), but lacks verified contact, payment/shipping setup, policy check, 0–100% score, and an explicit "Go live" button. |
| `ONB-06` | Must | **MISSING** | No policy page models, generator, or storefront footer links. |
| `ONB-07` | Should | **MISSING** | No post-launch celebration screen, WhatsApp share, or QR poster download. |
| `ONB-08` | Should | **MISSING** | No contextual help drawer, video/GIF slots, or help centre links. |

---

## Section 7 — Subscription & Billing (Shopit Revenue)

| ID | Priority | Status | Codebase Reality & Gaps |
|---|---|---|---|
| `BIL-01` | Must | **MISSING** | No 14-day free trial at signup, no trial expiry tracking, no top-bar countdown or T-3/T-1 reminders. |
| `BIL-02` | Must | **MISSING** | Current billing uses PhonePe Autopay (`subscribeToPlanAction` + `src/lib/phonepe/client.ts`), not Razorpay Subscriptions / Checkout. |
| `BIL-03` | Must | **BROKEN** | `src/lib/phonepe/` implements PhonePe salt-key checksums (broken for live `/pg/v1/pay` path hashing and outdated vs OAuth), with no `BillingProvider` interface; `subscribeToPlanAction` also sets an active subscription to `PENDING` before mandate checkout finishes. |
| `BIL-04` | Must | **MISSING** | Only `/api/webhooks/phonepe/subscription` exists (lacks idempotency & Razorpay events `subscription.charged`, `.pending`, `.halted`, `.cancelled`, `.completed`, `payment.failed`). |
| `BIL-05` | Must | **MISSING** | No upgrade proration, scheduled period-end downgrade, or limit-violation downgrade block. |
| `BIL-06` | Must | **MISSING** | No dunning notifications, 7-day grace period, or "temporarily closed" storefront gate. |
| `BIL-07` | Must | **MISSING** | `Plan.features` is an informational `string[]`; zero plan limits or feature flags are enforced anywhere in dashboard or storefront actions. |
| `BIL-08` | Must | **PARTIAL** | `/dashboard/stores/[storeId]/billing` shows current status and plan cards, but lacks next charge date, payment method, GST invoices for Shopit's fee, and cancel-at-period-end. |
| `BIL-09` | Could | **MISSING** | No SaaS plan coupons or referral codes. |

---

## Section 8 — Integrations Hub (BYO Credentials)

| ID | Priority | Status | Codebase Reality & Gaps |
|---|---|---|---|
| `INT-01`..`INT-08` | Must/Should | **MISSING** | No Settings -> Integrations page, no `MerchantIntegration` model, no guided setup drawers, no AES-256-GCM encryption utility, no test-connection endpoints, no per-store webhook URLs/secrets, no integration audit log or health monitor. |
| `PAY-01` | Must | **BROKEN** | Only `src/lib/phonepe/` exists using global `.env` credentials (not per-merchant BYO keys), with broken live `/pg/v1/pay` checksum (omits endpoint path) and no `PaymentProvider` adapter for Razorpay, Cashfree, or PhonePe OAuth. |
| `PAY-02` | Must | **MISSING** | Checkout hardcodes "Pay with PhonePe"; no gateway selection, multi-gateway support, or COD option. |
| `PAY-03` | Must | **MISSING** | `OrderConfirmationPage` passively reads DB (`order.status`) without server-side status polling/verification fallback; `/api/webhooks/phonepe/order` lacks idempotency (replays double-decrement stock) and `/dev/phonepe-mock` (`simulatePhonePeAction`) is unprotected in production. |
| `PAY-04` | Must | **MISSING** | No reconciliation job for payments stuck in `PENDING` / `INITIATED` > 15 min. |
| `PAY-05` | Must | **MISSING** | No `Refund` model or full/partial gateway/COD refund flow. |
| `SHP-01`..`SHP-04` | Must/Should | **MISSING** | No `ShippingProvider` adapter, Delhivery/Shiprocket/Self-ship integrations, shipping rules, courier choice, or tracking webhook/polling. |
| `MSG-01`..`MSG-03` | Must/Should | **MISSING** | No `NotificationChannel` interface, SMTP/MSG91/WhatsApp Cloud API adapters, DLT/Meta template guides, or monthly usage counter. |

---

## Section 9 — Catalog Management

| ID | Priority | Status | Codebase Reality & Gaps |
|---|---|---|---|
| `CAT-01` | Must | **PARTIAL** | `ProductForm` + `product-actions.ts` support title, markdown-lite description, price, up to 6 image URLs, and `isActive` toggle. Missing compare-at MRP (% OFF badge), cost price, up to 10 images, YouTube/MP4 video, and `ACTIVE/DRAFT/ARCHIVED` status. |
| `CAT-02` | Must | **BROKEN** | `ProductVariant` is a flat single-option list (`optionName`, `optionValue`, `priceAdjustmentInPaise`), not a 3-option combinatorial matrix with per-variant MRP/barcode/weight/image. Moreover, `updateProductAction` deletes and recreates all variants on every save, breaking in-flight cart `variantId`s. |
| `CAT-03` | Must | **PARTIAL** | Inventory tracks per product/variant and decrements in order webhook, but lacks `trackInventory` toggle, per-product `lowStockThreshold`, auto hide/sold-out behavior, `continueSellingWhenOutOfStock`, and restocking on cancel/return. |
| `CAT-04` | Must | **MISSING** | No `hsnCode`, `gstRate`, `taxInclusive`, `weight`, or `dimensions` on `Product` / `ProductVariant`. |
| `CAT-05` | Must | **PARTIAL** | Flat `Category` CRUD exists (`categories/page.tsx` + `category-actions.ts`), but no 2-level nesting (`parentId`) and no manual/automatic `Collection` model. |
| `CAT-06` | Must | **MISSING** | No CSV template download, import parser/job, image fetch to storage, or CSV export. |
| `CAT-07` | Should | **MISSING** | No bulk edit grid for price/stock/status. |
| `CAT-08` | Must | **PARTIAL** | Up to 6 raw URL strings stored in `Product.images` (`String[]`); no file upload, drag-and-drop reorder, crop, WebP/AVIF compression, CDN, or alt text. |
| `CAT-09` | Should | **MISSING** | No `SizeChart` or `ProductFaq` models/UI. |
| `CAT-10` | Must | **EXISTING** | `CustomFieldDefinition` (`TEXT`, `NUMBER`, `BOOLEAN`, `SELECT`, `COLOR_SWATCH`) for `PRODUCT` and `STORE` scopes works end-to-end across builder, forms, validation (`custom-fields.ts`), specs display, and discovery filtering. |
| `CAT-11` | Must | **MISSING** | `Product` only auto-generates `slug` on create (`updateProductAction` doesn't allow editing slug); no `metaTitle`, `metaDescription`, or `ogImage`. |
| `CAT-12` | Should | **MISSING** | Admin `/products` table has no search, filters, duplicate button, tags, or vendor/brand field. |

---

## Section 10 — Storefront & Themes

| ID | Priority | Status | Codebase Reality & Gaps |
|---|---|---|---|
| `STF-01` | Must | **PARTIAL** | All 6 templates (`minimal`, `classic`, `bold`, `fashion`, `food`, `electronics`) and 4 product card styles exist and render shared components, **but** `/customize` has no UI or server action to switch `templateId` after store creation. |
| `STF-02` | Must | **PARTIAL** | `/customize` (`ThemeForm`) edits `primaryColor`, `secondaryColor`, `logoUrl`, `heroHeadline`, `heroSubtext` and saves directly. Missing split-screen live preview, mobile/desktop toggle, favicon, curated fonts, button style, header layout, and Draft vs Publish state. |
| `STF-03` | Must | **MISSING** | Home pages have fixed template layouts (hero + filter bar + product grid); no configurable/reorderable sections (`ThemeSection`). |
| `STF-04` | Should | **MISSING** | No announcement/hello bar with countdown or dismiss state. |
| `STF-05` | Must | **MISSING** | Storefront headers only link to Home, Wishlist, and Cart; no navigation menu builder. |
| `STF-06` | Must | **MISSING** | No static pages editor or Contact form inbox. |
| `STF-07` | Must | **PARTIAL** | `FilterBar` + `buildProductWhere` + `filterByCustomFields` support search (`q`), category, `SELECT` custom fields, and sort in URL query params. Missing search autocomplete suggestions, price-range filter, and in-stock filter. |
| `STF-08` | Must | **PARTIAL** | Product page has multi-image gallery (`ProductGallery`), variant selector with disabled sold-out pills, reviews, and related products. Missing image zoom, MRP/% off, pincode EDD check, size chart modal, FAQ, recently viewed, and sticky mobile Add-to-Cart. |
| `STF-09` | Should | **MISSING** | No Best sellers, Most viewed, or Recently viewed blocks. |
| `STF-10` | Should | **PARTIAL** | `Review` + `ReviewForm` + `RatingStars` exist, but lack optional photos, verified-buyer badge, and merchant moderation (`approve`/`hide` — reviews go live unmoderated immediately). |
| `STF-11` | Must | **MISSING** | No WhatsApp chat bubble. |
| `STF-12` | Must | **PARTIAL** | All 6 template layouts hardcode `"Powered by Shopit"` in the footer with no plan-entitlement check to remove it. |
| `STF-13` | Should | **MISSING** | No maintenance / store-closed mode with HTTP 503 or preview password. |

---

## Section 11 — Custom Domains & SSL

| ID | Priority | Status | Codebase Reality & Gaps |
|---|---|---|---|
| `DOM-01` | Must | **BROKEN** | `setCustomDomainAction` validates regex and uniqueness across stores, but does **not** strip `http://`/paths (`https://shop.com/` fails validation), and `getStoreByParam` resolves unverified (`PENDING`/`FAILED`) `customDomain` values! |
| `DOM-02` | Should | **MISSING** | No NS registrar detection or registrar-specific setup guides. |
| `DOM-03` | Must | **PARTIAL** | `verifyDomainAction` checks `_shopit-verify.<domain>` TXT record manually on click; no A/CNAME checks, no automatic 2-min polling, no plain-language fix hints. |
| `DOM-04` | Must | **MISSING** | No Caddy configuration or `/api/internal/domain-allowed` ask endpoint; SSL is explicitly noted as out of scope in `DomainForm`. |
| `DOM-05` | Must | **MISSING** | Only 1 `customDomain` string on `Store`; no primary domain selection or 301 redirects across apex/www/subdomain. |
| `DOM-06` | Should | **MISSING** | No daily DNS re-check or cert expiry monitor. |
| `DOM-07` | Must | **PARTIAL** | `removeCustomDomainAction` clears `Store.customDomain` safely (subdomain continues working), though lacks confirmation/graceful handling of multiple domains. |
| `DOM-08` | Must | **BROKEN** | `getStoreByParam` uses per-request `React.cache()` only; no cross-request Redis/in-memory 60s cache exists, causing DB lookups on every page hit. |

---

## Section 12 — Shopper Experience & Checkout

| ID | Priority | Status | Codebase Reality & Gaps |
|---|---|---|---|
| `SHO-01` | Must | **MISSING** | No shopper accounts, OTP login, saved addresses, or shopper order history. |
| `SHO-02` | Must | **PARTIAL** | Guest checkout works end-to-end (`checkoutAction`), but one-tap post-order account creation via matching phone is missing. |
| `SHO-03` | Must | **PARTIAL** | Cookie-based cart supports add, quantity change, and remove (`cart-actions.ts`), and coupon code input is on `/checkout` (not `/cart`). Missing savings summary, free-shipping progress bar, and DB-synced logged-in cart. |
| `SHO-04` | Must | **PARTIAL** | `CheckoutForm` is a single-page form (name, email, phone, address, city, pincode, discount code), but lacks phone-first flow, pincode city/state autofill, shipping method/EDD, and payment method picker. |
| `SHO-05` | Must | **MISSING** | No pincode serviceability check or COD availability filter. |
| `SHO-06` | Must | **PARTIAL** | `OrderConfirmationPage` displays subtotal, discount, and total; checkout form itself shows **no** live price breakdown (subtotal, discount, shipping, COD fee, GST, total) before redirecting to payment! |
| `SHO-07` | Must | **PARTIAL** | `OrderConfirmationPage` displays order number, items, status badge, and totals, but has **no** live polling/auto-update (tells shopper to refresh manually) and no tracking link. |
| `SHO-08` | Must | **MISSING** | No public `/track` order tracking page by order number + phone. |
| `SHO-09` | Should | **MISSING** | No shopper self-service cancellation or return/exchange request flow. |
| `SHO-10` | Must | **MISSING** | No 10-minute inventory reservation during checkout; concurrent buyers can oversell stock into negative inventory. |

---

## Section 13 — Orders & Fulfilment

| ID | Priority | Status | Codebase Reality & Gaps |
|---|---|---|---|
| `ORD-01` | Must | **PARTIAL** | `/dashboard/stores/[storeId]/orders` lists all orders in a flat unpaginated table; missing status tabs, search, filters, counts, and pagination. |
| `ORD-02` | Must | **PARTIAL** | Orders table shows basic columns (number, customer, item count, total, status) with `Mark fulfilled` / `Cancel` buttons for `PAID` orders; no `/orders/[orderId]` detail view, address view, payment ref, timeline, or notes. |
| `ORD-03`..`ORD-06` | Must/Should | **MISSING** | No 1-click ship, bulk ship/labels, packing slip/manifest PDF, or manual order + payment link creation. |
| `ORD-07` | Must | **PARTIAL** | `updateOrderStatusAction` allows setting `PAID` -> `CANCELLED`, but does **not** capture a reason, initiate a gateway refund, or restock inventory. |
| `ORD-08`..`ORD-11` | Must/Should | **MISSING** | No returns queue, COD remittance dashboard, new-order merchant alerts, or CSV export. |

---

## Section 14 — GST Invoicing

| ID | Priority | Status | Codebase Reality & Gaps |
|---|---|---|---|
| `GST-01`..`GST-07` | Must/Should | **MISSING** | Zero GST invoicing logic: no `TaxSettings`, no FY sequential numbering, no CGST+SGST vs IGST split, no invoice/Bill of Supply PDF, no credit notes, no GSTR-1 CSV export. |

---

## Section 15 — Marketing & Growth

| ID | Priority | Status | Codebase Reality & Gaps |
|---|---|---|---|
| `MAR-01` | Must | **PARTIAL** | `Discount` supports `PERCENT` and `FIXED` codes with `isActive` and `expiresAt`. Missing `FREE_SHIPPING`, `BXGY`, min order, max cap, usage limits (total/per customer), first-order only, start date, product/collection targeting, and specific rejection reasons. |
| `MAR-02`..`MAR-08` | Must/Should/Could | **MISSING** | No automatic discounts, abandoned-cart capture/recovery, per-store `sitemap.xml`/`robots.txt`/JSON-LD/301 redirects, Google/Meta feeds, GA4/GTM/Meta Pixel tracking, newsletter capture, or truthful social proof. |

---

## Section 16 — Notifications

| ID | Priority | Status | Codebase Reality & Gaps |
|---|---|---|---|
| `NOT-01`..`NOT-05` | Must/Should | **MISSING** | Zero email/SMS/WhatsApp notification infrastructure, BullMQ queue, templates, logs, or unsubscribe support. |

---

## Section 17 — Merchant Dashboard, Analytics & Staff

| ID | Priority | Status | Codebase Reality & Gaps |
|---|---|---|---|
| `ANA-01` | Must | **PARTIAL** | `/analytics` shows 30-day total revenue (`getRevenueSeries`), but lacks date-range picker, period comparison, orders count, AOV, conversion rate, and returning customer rate. |
| `ANA-02` | Must | **PARTIAL** | Recharts `RevenueChart`, `TopProductsTable`, and `LowStockAlerts` exist; missing orders-by-status, prepaid vs COD split, and top cities charts. |
| `ANA-03` | Should | **MISSING** | No first-party storefront funnel event tracking. |
| `ANA-04` | Must | **MISSING** | No Customers list/detail/merge/CSV export. |
| `STA-01` | Must | **MISSING** | Single `Store.ownerId` only; no staff invite/accept/revoke flows. |
| `STA-02` | Must | **PARTIAL** | `requireStoreOwnership` in `src/lib/dal.ts` enforces owner-only access on merchant dashboard routes/actions (returns 404 via `notFound()`), but there is no RBAC role matrix (`Manager`, `Order Staff`, `Catalog Staff`) returning 403. |
| `STA-03`, `STA-04` | Must/Should | **MISSING** | No `ActivityLog` and no owner 2FA OTP. |

---

## Section 18 — Shopit Super-Admin Panel

| ID | Priority | Status | Codebase Reality & Gaps |
|---|---|---|---|
| `ADM-01`..`ADM-11` | Must/Should/Could | **MISSING** | Zero super-admin models, auth, domain routing, dashboard, impersonation, plan editor, domain monitor, or queue monitor. |

---

## Section 19 — UI/UX Requirements

| ID | Priority | Status | Codebase Reality & Gaps |
|---|---|---|---|
| `UX-01` | Must | **PARTIAL** | `src/app/globals.css`, `src/lib/design-tokens.ts`, `Button`, `Input`, `Label`, `StatusBadge` exist, but selects, textareas, tables, modals, drawers, tabs, and toasts are ad-hoc per file. |
| `UX-02` | Must | **PARTIAL** | Dashboard layout (`src/app/dashboard/layout.tsx`) is a simple top header + stacked cards without sidebar navigation, mobile bottom nav, or sticky mobile form CTAs. |
| `UX-03`..`UX-09` | Must/Should/Could | **MISSING** | No consistent empty states with CTAs, inline help tooltips, `Cmd+K` global search, WCAG `axe-core` audit, unsaved-changes guard/autosave, i18n message catalogue, or merchant usability testing. |

---

## Section 20 — Non-Functional Requirements Summary

- **Performance:** No ISR/caching on storefronts; `filterByCustomFields` and `getLowStockProducts` filter in Node memory; no DB pagination on products/orders.
- **Scalability:** Missing Redis/BullMQ; single-host stateful cookie carts cannot support abandoned-cart recovery or multi-device sync.
- **Security & Secrets:** Critical gaps found (see [SECURITY_AUDIT.md](./SECURITY_AUDIT.md)), including exposed `/dev/phonepe-mock` server action, missing rate limiting, missing webhook idempotency, and missing encryption utility.
- **Code Quality & Tests:** `tsconfig.json` has `"strict": true` and ESLint is configured, **but there are zero automated tests** (no unit, contract, or E2E test runner installed).
