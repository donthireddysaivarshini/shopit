# Shopit — Database Audit

> **Inspected files:** [prisma/schema.prisma](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/prisma/schema.prisma), [prisma/seed.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/prisma/seed.ts), [prisma.config.ts](file:///c:/Users/dsaiv/OneDrive/Documents/Desktop/personal/shopit/Shopit/Shopit/prisma.config.ts), and all 6 SQL migrations in `prisma/migrations/`.

---

## 1. Existing Schema Overview & Prisma 7 Mechanics

- **ORM & Driver:** Prisma 7 (`prisma@7.8.0`) using the new `prisma-client` generator outputting to `src/generated/prisma` and connecting via `@prisma/adapter-pg` (`pg` pool).
- **Django ORM Comparison:**
  - `schema.prisma` combines Django's `models.py` + `TextChoices`/`IntegerChoices` (`enum`).
  - `onDelete: Cascade` / `Restrict` / `SetNull` must be explicitly declared on relations (Prisma defaults to `Restrict` for required relations and `SetNull` for optional ones, unlike Django's mandatory `on_delete`).
  - Monetary fields use `Int` in **paise** (₹1 = `100` paise), avoiding floating-point drift.
  - Flexible attributes (`Store.theme`, `Store.customFields`, `Product.customFields`, `Order.shippingAddress`, `Plan.features`, `Payment.rawResponse`) use PostgreSQL `JSONB` (`Json` in Prisma).

---

## 2. Entity-Relationship Diagram (Current MVP)

```mermaid
erDiagram
    User ||--o{ Account : has
    User ||--o{ Session : has
    User ||--o{ Store : owns

    Template ||--o{ Store : styles
    Plan ||--o{ Subscription : defines

    Store ||--|| Subscription : has
    Store ||--o{ CustomFieldDefinition : defines
    Store ||--o{ Category : organizes
    Store ||--o{ Product : sells
    Store ||--o{ Discount : offers
    Store ||--o{ Order : receives

    Category ||--o{ Product : groups
    Product ||--o{ ProductVariant : has
    Product ||--o{ Review : receives
    Product ||--o{ OrderItem : ordered_in

    Order ||--o{ OrderItem : contains
    Order ||--o{ Payment : paid_by
    Subscription ||--o{ Payment : billed_by
```

---

## 3. Inventory of All Existing Models (15 Models, 9 Enums)

### A. Authentication (Auth.js v5 Shape)
1. **`User`** (`id`, `name?`, `email` unique, `emailVerified?`, `passwordHash?`, `image?`, `createdAt`)
   - Relations: `accounts[]`, `sessions[]`, `stores[]`.
   - **Gaps:** No `phone`/`mobile` field, no `phoneVerifiedAt`, no `failedLoginAttempts`/`lockedUntil`, no `twoFactorEnabled`, no distinction between merchant/staff vs. super-admin.
2. **`Account`** (`userId` -> `User` Cascade, `provider`, `providerAccountId`, OAuth token fields) — unused because only `Credentials` provider is configured.
3. **`Session`** (`sessionToken` unique, `userId` -> `User` Cascade, `expires`) — unused because `auth.ts` sets `session: { strategy: "jwt" }`.
4. **`VerificationToken`** (`identifier`, `token` unique, `expires`) — unused today (no email verification or password reset tokens are created).

### B. Storefront Templates & Merchant Stores (Tenancy Root)
5. **`Template`** (`id`, `key` unique, `name`, `description`, `previewImageUrl`, `defaultTheme` Json, `createdAt`)
   - Seeded with 6 templates: `minimal`, `classic`, `bold`, `fashion`, `food`, `electronics`.
   - **Gaps:** No `isEnabled` flag, no `isNew` / tier gating flag (`ADM-07`), `previewImageUrl` points to `/templates/*.svg` which **do not exist** in `public/`!
6. **`Store`** (`id`, `ownerId` -> `User` **Restrict**, `name`, `subdomain` unique, `customDomain?` unique, `domainStatus` [`NONE|PENDING|VERIFIED|FAILED`], `domainVerificationToken?`, `templateId` -> `Template` **Restrict**, `theme` Json, `status` [`DRAFT|ACTIVE|SUSPENDED`], `currency` default `"INR"`, `productCardStyle` [`MINIMAL|IMAGE_FOCUSED|QUICK_ADD|DETAILED`], `customFields` Json, `createdAt`, `updatedAt`)
   - **Store Ownership & User-Store Relationship:** Strictly **1-to-many** (`User` 1 -> N `Store` via `Store.ownerId`). There is **no** join table (`StoreMember`) for multi-user staff access or roles.
   - **Domain Model Limitation:** `customDomain` is a single nullable string directly on `Store`, so a store cannot have both `example.com` and `www.example.com` tracked separately with primary/redirect flags (`DOM-05`).
   - **Missing PRD Fields:** `businessCategory`, onboarding step/progress state, `maintenanceMode` / `maintenanceMessage` / `previewPassword`, `poweredByHidden`, `trialEndsAt` / store launch timestamp, policy page links, pixel IDs (GA4/GTM/Meta), WhatsApp chat number.

### C. Catalog & Merchandising
7. **`CustomFieldDefinition`** (`id`, `storeId` -> `Store` Cascade, `scope` [`PRODUCT|STORE`], `key`, `label`, `fieldType` [`TEXT|NUMBER|BOOLEAN|SELECT|COLOR_SWATCH`], `options` `String[]`, `required`, `sortOrder`, `createdAt`; `@@unique([storeId, scope, key])`)
   - Well-modeled for MVP; matches `CAT-10`.
8. **`Category`** (`id`, `storeId` -> `Store` Cascade, `name`, `slug`, `createdAt`; `@@unique([storeId, slug])`)
   - **Gaps:** Flat only; no `parentId` for 2-level nesting (`CAT-05`), no `imageUrl`/`description`/`sortOrder`, and no `Collection` model (manual/smart collections).
9. **`Product`** (`id`, `storeId` -> `Store` Cascade, `name`, `slug`, `description`, `priceInPaise`, `images` `String[]`, `inventory`, `isActive`, `customFields` Json, `categoryId?` -> `Category` SetNull, `createdAt`, `updatedAt`; `@@unique([storeId, slug])`)
   - **Gaps:** Missing `compareAtPriceInPaise` (MRP), `costPriceInPaise`, `videoUrl`, `status` (`ACTIVE|DRAFT|ARCHIVED` instead of boolean `isActive`), `trackInventory`, `lowStockThreshold`, `continueSellingWhenOutOfStock`, `hsnCode`, `gstRateBps`, `taxInclusive`, `weightGrams`, `dimensionsJson`, `vendor`, `tags` `String[]`, `isSample`, SEO fields (`metaTitle`, `metaDescription`, `ogImageUrl`), and image `alt` texts.
10. **`ProductVariant`** (`id`, `productId` -> `Product` Cascade, `optionName`, `optionValue`, `priceAdjustmentInPaise`, `inventory`, `sku?`, `sortOrder`, `createdAt`; `@@unique([productId, optionName, optionValue])`)
    - **Critical Structural Gap (`CAT-02`):** Explicitly modeled as a **flat list of single `(optionName, optionValue)` rows** rather than a combinatorial option matrix (up to 3 options, e.g., `Size × Color × Material` -> `ProductOption` + `ProductVariant` with `optionValues` / `priceInPaise` / `compareAtPriceInPaise` / `barcode` / `weightGrams` / `imageUrl`). Furthermore, `priceAdjustmentInPaise` forces relative pricing instead of independent per-variant price/MRP.
11. **`Review`** (`id`, `productId` -> `Product` Cascade, `authorName`, `rating`, `comment`, `createdAt`)
    - **Gaps:** Missing `storeId` (denormalized tenant index), `customerId?`, `isApproved` / moderation status (`STF-10`), `isVerifiedBuyer`, `images` `String[]`.

### D. Discounts, Orders & Payments
12. **`Discount`** (`id`, `storeId` -> `Store` Cascade, `code`, `type` [`PERCENT|FIXED`], `value`, `isActive`, `expiresAt?`, `createdAt`; `@@unique([storeId, code])`)
    - **Gaps:** Missing `FREE_SHIPPING` / `BXGY` types, `isAutomatic`, `minOrderInPaise`, `maxDiscountInPaise`, `usageLimitTotal`, `usageLimitPerCustomer`, `usageCount`, `firstOrderOnly`, `startsAt`, and product/collection targeting (`MAR-01`, `MAR-02`).
13. **`Order`** (`id`, `storeId` -> `Store` **Restrict**, `orderNumber` unique, `status` [`PENDING_PAYMENT|PAID|FULFILLED|CANCELLED|FAILED`], `customerName`, `customerEmail`, `customerPhone`, `shippingAddress` Json, `subtotalInPaise`, `discountCode?`, `discountInPaise`, `totalInPaise`, `createdAt`, `updatedAt`)
    - **Gaps:**
      - `orderNumber` is globally unique rather than `@@unique([storeId, orderNumber])` (or per-store readable sequence).
      - No `customerId` relation to a `Customer` record (`SHO-01`, `ANA-04`).
      - Missing `OrderStatus` values required by PRD Sec 13.1: `CONFIRMED`, `READY_TO_SHIP`, `SHIPPED`, `OUT_FOR_DELIVERY`, `DELIVERED`, `RTO`, `RETURN_REQUESTED`, `RETURNED`, `REFUNDED`.
      - Missing payment method (`PREPAID` vs `COD`), `codFeeInPaise`, `shippingFeeInPaise`, `taxTotalInPaise`, `isTaxInclusive`, `notes`, `cancelledReason`, `inventoryReservedUntil`, and `billingAddress` / shopper `gstin`.
14. **`OrderItem`** (`id`, `orderId` -> `Order` Cascade, `productId` -> `Product` **Restrict**, `variantId?` [no FK!], `variantLabelSnapshot?`, `productNameSnapshot`, `priceInPaiseSnapshot`, `quantity`)
    - **FK Risk:** `productId` uses `onDelete: Restrict` while `Product` is `Cascade` from `Store`. Deleting a product that has ever been ordered **fails with a Postgres FK violation** (`OrderItem_productId_fkey`). Meanwhile `variantId` has **no FK at all** (and `updateProductAction` deletes/recreates variants on every save, breaking `variantId` matching).
    - **GST Gaps:** Missing `skuSnapshot`, `hsnCodeSnapshot`, `gstRateSnapshot`, `taxableValueInPaise`, `cgstInPaise`, `sgstInPaise`, `igstInPaise`.
15. **`Payment`** (`id`, `purpose` [`SUBSCRIPTION_MANDATE|SUBSCRIPTION_EXECUTION|STOREFRONT_ORDER`], `status` [`INITIATED|SUCCESS|FAILED|PENDING`], `amountInPaise`, `merchantTransactionId` unique, `phonepeTransactionId?`, `subscriptionId?` -> `Subscription` SetNull, `orderId?` -> `Order` SetNull, `rawResponse?` Json, `createdAt`, `updatedAt`)
    - **Gaps:** Tightly coupled to PhonePe (`phonepeTransactionId`, `merchantTransactionId`). Lacks `provider` (`RAZORPAY|PHONEPE|CASHFREE|COD`), `providerOrderId`, `providerPaymentId`, `storeId`, `method`, and a `Refund` model (`PAY-05`).

### E. Shopit Subscriptions (Merchant Billing)
16. **`Plan`** (`id`, `key` unique, `name`, `priceInPaise`, `billingInterval` default `"MONTHLY"`, `features` Json)
    - **Gaps:** `features` is an unstructured string array (`["Up to 50 products", ...]`) used only for display, with **zero structured entitlements JSON** (max products, max staff, allowed gateways, shipping providers, CSV, feeds, "Powered by Shopit" removal). Missing `yearlyPriceInPaise`, `razorpayMonthlyPlanId`, `razorpayYearlyPlanId`, `isActive`, `sortOrder` (`BIL-01`..`BIL-09`, `ADM-06`).
17. **`Subscription`** (`id`, `storeId` unique -> `Store` **Restrict**, `planId` -> `Plan` **Restrict**, `status` [`PENDING|ACTIVE|PAST_DUE|CANCELLED`], `phonepeMandateId?`, `phonepeSubscriptionId?`, `currentPeriodEnd?`, `createdAt`, `updatedAt`)
    - **Gaps:** Missing `TRIALING`, `HALTED`, `COMPLETED` statuses; missing `trialEndsAt`, `gracePeriodEndsAt`, `cancelAtPeriodEnd`, `billingInterval`, `provider` / `razorpaySubscriptionId` / `razorpayCustomerId`, `pendingPlanId` (for proration/downgrade scheduling).

*(Correction: total existing models = **17** (`User`, `Account`, `Session`, `VerificationToken`, `Template`, `Store`, `Discount`, `CustomFieldDefinition`, `Product`, `Category`, `Review`, `ProductVariant`, `Plan`, `Subscription`, `Order`, `OrderItem`, `Payment`) and **9 enums**.)*

---

## 4. Missing Models Required by Phase 1 PRD

Cross-referencing PRD Section 21.3 and all functional sections (5–18):

| Domain | Missing Prisma Models | PRD Reference |
|---|---|---|
| **Staff & RBAC** | `StoreMember` (`userId`, `storeId`, `role`: `OWNER|MANAGER|ORDER_STAFF|CATALOG_STAFF`), `StoreInvite` | Sec 3.1, `STA-01`, `STA-02` |
| **Auth & OTP** | `OtpChallenge` (phone, purpose, hashedOtp, attempts, expiresAt, cooldown), `PasswordResetToken` | `AUTH-01`..`03`, `SHO-01`, `STA-04` |
| **Store Tax & Profile** | `StoreProfile` / `TaxSettings` (legalName, PAN, GSTIN, stateCode, address, invoicePrefix, signatureUrl, pricesIncludeTax, compositionScheme, invoiceTrigger), `PolicyPage` / `Page`, `Menu`, `MenuItem`, `ThemeSection`, `ContactSubmission` | `ONB-02`..`06`, `GST-01`, `STF-03`..`06` |
| **Integrations (BYO)** | `MerchantIntegration` (storeId, category, provider, mode, encryptedCredentials, webhookSecretEncrypted, status, consecutiveFailures, lastTestedAt), `WebhookEventLog` (idempotency & retry monitor) | `INT-01`..`08`, `BIL-04`, `ADM-11` |
| **Billing** | `BillingInvoice` (GST invoice for Shopit's SaaS fee), `PlanCoupon`, `PlanCouponRedemption` | `BIL-08`, `BIL-09` |
| **Catalog** | `ProductOption` + `ProductOptionValue` (for variant matrix), `Collection`, `ProductCollection`, `SizeChart`, `ProductFaq`, `CsvImportJob` | `CAT-02`, `CAT-05`, `CAT-06`, `CAT-09` |
| **Shoppers** | `Customer` (per-store, keyed by phone/email), `CustomerAddress`, `Cart` + `CartItem` (DB persistence for logged-in shoppers & recovery), `WishlistItem`, `StockReservation` (10-min TTL) | `SHO-01`..`04`, `SHO-10`, `ANA-04` |
| **Fulfilment & Returns** | `Shipment`, `ShipmentEvent`, `ReturnRequest`, `ReturnItem`, `Refund`, `OrderEvent` (activity timeline) | `ORD-02`, `ORD-03`, `ORD-08`, `PAY-05`, `SHP-04` |
| **GST Invoicing** | `Invoice`, `InvoiceLine`, `CreditNote`, `InvoiceSequence` (atomic FY-wise counter per store) | `GST-01`..`07` |
| **Domains** | `Domain` (move off `Store.customDomain` to support `apex` + `www`, `isPrimary`, `sslStatus`, `dnsChecksJson`, `lastCheckedAt`) | `DOM-01`..`08` |
| **Marketing & Analytics** | `AbandonedCart`, `SlugRedirect` (301 on product/category slug change), `NewsletterSubscriber`, `AnalyticsEvent` (funnel tracking) | `MAR-03`, `MAR-04`, `MAR-07`, `ANA-03` |
| **Notifications** | `NotificationSetting`, `NotificationTemplate`, `NotificationLog` | `NOT-01`..`05`, `MSG-03` |
| **Audit & Super-Admin** | `ActivityLog` (180-day merchant audit log), `AdminUser`, `AdminAuditLog`, `ImpersonationSession`, `PlatformAnnouncement`, `MerchantSupportNote` | `STA-03`, `ADM-01`..`11` |

---

## 5. Indexing & Query Performance Gaps

Currently, **the only indexes in the database are primary keys and `@@unique` constraints**. Missing critical secondary indexes for Phase 1 scale (50k products, 5k orders/day):
- `Order(storeId, status, createdAt DESC)` — for `ORD-01` paginated order tabs (< 1s for 10k orders).
- `Order(storeId, customerPhone)` & `Order(orderNumber, customerPhone)` — for `SHO-08` public order tracking and `ANA-04` customer merge.
- `Product(storeId, isActive, createdAt DESC)` and `Product(storeId, categoryId)` — for storefront catalog & `CAT-12` admin search.
- `Payment(status, createdAt)` — for `PAY-04` 15-minute pending payment reconciliation job.
- `Subscription(status, currentPeriodEnd)` — for renewal/dunning/trial expiry sweeps.
- `Review(productId, createdAt DESC)` — for product detail pages.

---

## 6. Potential Migration Risks

1. **Product Deletion Blocked by `OrderItem.productId` (`Restrict`):** Attempting to delete a product with past orders throws a Prisma `P2003` foreign-key error (unhandled 500 in `deleteProductAction`). Soft-delete (`archivedAt` / `status = ARCHIVED`) or nullable `productId` with `SetNull` + snapshot columns is needed before exposing archive/delete flows.
2. **Variant Matrix Migration (`CAT-02`):** Existing `ProductVariant` rows store flat `(optionName, optionValue, priceAdjustmentInPaise)`. Migrating to an `Option × Option` matrix requires a **non-destructive data migration script** that:
   - Groups existing `ProductVariant` rows by `optionName` into `ProductOption` records.
   - Computes absolute `priceInPaise = Product.priceInPaise + priceAdjustmentInPaise`.
   - Preserves existing `ProductVariant.id` values (and updates `OrderItem.variantId` if needed) so active orders/carts don't break.
3. **`Store.ownerId` -> `StoreMember` Transition:** Moving to `StoreMember` must backfill an `OWNER` row for every existing `Store.ownerId` inside a transaction before dropping or deprecating `Store.ownerId` (keep `ownerId` read-compatible or synced during transition).
4. **Domain Model Extraction (`Store.customDomain` -> `Domain`):** Existing non-null `Store.customDomain` rows must be backfilled into `Domain` with `isPrimary: true` and mapped `status` before removing the columns from `Store`.
5. **`Order.orderNumber` Format & `InvoiceSequence` Concurrency:** Current `orderNumber` (`SO-${Date.now().toString(36)}`) can collide under concurrent checkouts. GST invoice numbering (`GST-02`: `SHP/2026-27/0001` with zero gaps/duplicates) requires transactional `SELECT ... FOR UPDATE` or atomic `UPDATE ... RETURNING` on an `InvoiceSequence(storeId, financialYear)` row inside PostgreSQL.
6. **Plan Key & Price Replacement:** Seeded plans are `basic` (₹499) and `pro` (₹1,499), whereas PRD proposes `starter` (₹499), `growth` (₹999), `pro` (₹1,999). Existing `Subscription` rows reference `Plan.id` via `Restrict`; updating plans must remap or grandfather existing subscriptions safely.
7. **Prisma 7 Migration Lock & Shadow DB:** Remember never to edit applied migrations in `prisma/migrations/`; new schema changes must be additive forward migrations with explicit backfill SQL where `NOT NULL` columns are introduced.
