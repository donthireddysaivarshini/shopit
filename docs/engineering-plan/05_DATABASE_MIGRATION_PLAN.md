# 05 — Database Migration & Backfill Plan

**Rule:** Never edit any of the 6 already-applied migrations in `prisma/migrations/`. Every schema evolution uses forward-only, additive Prisma migrations paired with transactional SQL/TypeScript backfill scripts, dual-read compatibility where needed, and post-migration verification queries.

---

## 1. Migration Principles for Zero-Data-Loss Evolution

1. **Expand -> Backfill -> Enforce -> Contract:**
   - **Expand:** Add new tables and nullable columns first.
   - **Backfill:** Populate new structures from existing `Store`, `ProductVariant`, `Order`, `Subscription`, and `Plan` rows inside PostgreSQL transactions.
   - **Enforce:** Switch application reads/writes to the new tables and add `NOT NULL` / FK constraints only after validation queries return 0 anomalies.
   - **Contract:** Drop deprecated columns (`Store.ownerId`, `Store.customDomain`, `Store.domainStatus`, `ProductVariant.optionName`/`optionValue`/`priceAdjustmentInPaise`) in a dedicated cleanup migration **after** at least one full release cycle in staging/production.
2. **Pre-Migration Backup:** Always run `pg_dump -Fc` and verify restore size before executing migrations against staging or production.

---

## 2. Ordered Migration Sequence (M01 – M10)

### M01 — Security Indexes, `User` Hardening & `StoreMember` RBAC
- **Existing Structure:** `User` has only email/passwordHash; `Store` has single `ownerId`; `OrderItem.productId` is `onDelete: Restrict`; no secondary indexes.
- **New Structure:**
  - Add `sessionVersion`, `phone`, `phoneVerifiedAt`, `failedLoginAttempts`, `lockedUntil`, `twoFactorEnabled`, `updatedAt` to `User`.
  - Add `StoreMember`, `StoreInvite`, `OtpChallenge`, `ActivityLog`, `WebhookEventLog`.
  - Alter `OrderItem.productId` to nullable (`String?`) with `onDelete: SetNull`, and add `Product.deletedAt` + `Product.status` (`ProductStatus` default `ACTIVE` mapped from `isActive`).
  - Add secondary indexes on `Order`, `Product`, `Payment`, `Subscription`, `Review`.
- **Backfill Strategy:**
  ```sql
  INSERT INTO "StoreMember" ("id", "storeId", "userId", "role", "isActive", "createdAt", "updatedAt")
  SELECT 'sm_' || "id", "id", "ownerId", 'OWNER', true, "createdAt", NOW()
  FROM "Store"
  ON CONFLICT ("storeId", "userId") DO NOTHING;

  UPDATE "Product" SET "status" = CASE WHEN "isActive" THEN 'ACTIVE'::"ProductStatus" ELSE 'DRAFT'::"ProductStatus" END;
  ```
- **Compatibility:** Keep `Store.ownerId` populated on store creation during transition (`createStoreAction` writes both `Store.ownerId` and `StoreMember`).
- **Validation Query:** `SELECT count(*) FROM "Store" s LEFT JOIN "StoreMember" m ON m."storeId" = s."id" AND m."role" = 'OWNER' WHERE m."id" IS NULL;` -> must equal `0`.
- **Rollback:** Drop newly added tables/columns (existing `Store.ownerId` & `Product.isActive` remain intact).

### M02 — `Domain` Extraction (Safe Custom Domain Transition)
- **Existing Structure:** `Store.customDomain`, `Store.domainStatus`, `Store.domainVerificationToken`.
- **New Structure:** Create `Domain` table (`hostname`, `isPrimary`, `verificationToken`, `status`, `sslStatus`, `dnsChecks`, `lastCheckedAt`, `verifiedAt`).
- **Backfill Strategy:**
  ```sql
  INSERT INTO "Domain" ("id", "storeId", "hostname", "isPrimary", "verificationToken", "status", "sslStatus", "createdAt", "updatedAt")
  SELECT
    'dom_' || "id",
    "id",
    LOWER("customDomain"),
    true,
    COALESCE("domainVerificationToken", ''),
    "domainStatus",
    CASE WHEN "domainStatus" = 'VERIFIED' THEN 'ACTIVE'::"SslStatus" ELSE 'PENDING'::"SslStatus" END,
    "createdAt",
    NOW()
  FROM "Store"
  WHERE "customDomain" IS NOT NULL;
  ```
- **Compatibility:** `domain-actions.ts` and `store-resolution.ts` switch to `Domain`; keep old `Store.customDomain*` columns untouched until M10 cleanup.
- **Validation Query:** Compare `SELECT count(*) FROM "Store" WHERE "customDomain" IS NOT NULL` vs `SELECT count(*) FROM "Domain"`.

### M03 — `Plan` Entitlements, Razorpay `Subscription` & `BillingInvoice`
- **Existing Structure:** `Plan` (`basic`, `pro`, string-array `features`), `Subscription` (`phonepeMandateId`, `phonepeSubscriptionId`).
- **New Structure:**
  - Expand `Plan` with `monthlyPriceInPaise`, `yearlyPriceInPaise`, `entitlements` (`Json`), `razorpayMonthlyPlanId`, `razorpayYearlyPlanId`, `isActive`, `sortOrder`.
  - Expand `Subscription` with `TRIALING`, `HALTED`, `COMPLETED` enum values, `billingInterval`, `provider`, `razorpaySubscriptionId`, `razorpayCustomerId`, `trialEndsAt`, `gracePeriodEndsAt`, `cancelAtPeriodEnd`, `pendingPlanId`.
  - Add `BillingInvoice`, `PlanCoupon`, `StoreProfile` (onboarding step & business info).
- **Backfill Strategy:**
  - Populate `Plan.monthlyPriceInPaise = priceInPaise`, `yearlyPriceInPaise = priceInPaise * 10`, and default `entitlements` JSON for `basic`/`pro` before seeding `starter`/`growth`/`pro`.
  - Existing `ACTIVE` `Subscription` rows retain `provider = 'PHONEPE_LEGACY'` until renewal/upgrade; new signups create `TRIALING` subscriptions.
- **Transaction Requirement:** Enum additions (`ALTER TYPE "SubscriptionStatus" ADD VALUE ...`) in PostgreSQL cannot run inside the same transaction block as DML using the new enum value — split enum DDL into its own migration file!
- **Validation Query:** Verify every `Plan` has non-null valid `entitlements` JSON matching Zod schema.

### M04 — `MerchantIntegration`, `Payment` Generalization & `Refund`
- **Existing Structure:** `Payment` (`purpose`, `phonepeTransactionId`, `merchantTransactionId`).
- **New Structure:** Add `MerchantIntegration`; add nullable `storeId`, `provider`, `providerOrderId`, `providerPaymentId`, `verifiedAt` to `Payment`; add `Refund`.
- **Backfill Strategy:**
  ```sql
  UPDATE "Payment" p
  SET "storeId" = o."storeId", "provider" = 'PHONEPE'
  FROM "Order" o
  WHERE p."orderId" = o."id" AND p."storeId" IS NULL;
  ```
- **Validation Query:** `SELECT count(*) FROM "Payment" WHERE "orderId" IS NOT NULL AND "storeId" IS NULL;` -> `0`.

### M05 — Catalog Enhancement & Non-Destructive Variant Matrix Migration
- **Existing Structure:** `ProductVariant` has `optionName`, `optionValue`, `priceAdjustmentInPaise`, `inventory`, `sku`.
- **New Structure:**
  - Add `Product` fields (`compareAtPriceInPaise`, `costPriceInPaise`, `videoUrl`, `trackInventory`, `lowStockThreshold`, `continueSellingOutOfStock`, `hsnCode`, `gstRateBps`, `taxInclusive`, `weightGrams`, `dimensionsJson`, `vendor`, `tags`, `isSample`, `seoTitle`, `seoDescription`, `ogImageUrl`).
  - Add `ProductOption`, `ProductOptionValue`, `Collection`, `ProductCollection`, `SizeChart`, `ProductFaq`, `CsvImportJob`, `SlugRedirect`; expand `Category` (`parentId`, `sortOrder`).
  - Expand `ProductVariant` with `title`, `optionKey`, `optionValuesJson`, `priceInPaise` (nullable initially), `compareAtPriceInPaise`, `barcode`, `weightGrams`, `imageUrl`, `isActive`, `updatedAt`.
- **Data Transformation & Backfill (TypeScript migration script inside `prisma.$transaction`):**
  1. For every `Product` with existing `ProductVariant` rows:
     - Group distinct `optionName` values -> create `ProductOption(productId, name, position)` and `ProductOptionValue(optionId, value, position)`.
     - Update each existing `ProductVariant` **in-place (preserving `id`!)**:
       - `title = "${optionName}: ${optionValue}"`
       - `optionKey = "${optionName}:${optionValue}"`
       - `optionValuesJson = { [optionName]: optionValue }`
       - `priceInPaise = product.priceInPaise + variant.priceAdjustmentInPaise`
  2. Enforce `ProductVariant.priceInPaise NOT NULL` and unique index `(productId, optionKey)` **after** backfill.
- **Compatibility:** Preserving existing `ProductVariant.id` ensures `OrderItem.variantId` and active shopper carts remain 100% valid!
- **Validation Query:** Compare `SELECT count(*) FROM "ProductVariant" WHERE "priceInPaise" IS NULL OR "optionKey" IS NULL;` -> `0`.

### M06 — Shoppers, Carts, `StockReservation` & Extended `Order`
- **New Structure:** Add `Customer`, `CustomerAddress`, `Cart`, `CartItem`, `AbandonedCart`, `StockReservation`, `OrderEvent`, `ShippingRule`, `Shipment`, `ShipmentEvent`, `ReturnRequest`, `ReturnItem`.
- **Enum Expansion:** Separate DDL migration adding `OrderStatus` values (`CONFIRMED`, `READY_TO_SHIP`, `SHIPPED`, `OUT_FOR_DELIVERY`, `DELIVERED`, `RTO`, `RETURN_REQUESTED`, `RETURNED`, `REFUNDED`).
- **Backfill Strategy:**
  - Map existing `Order.status = 'PAID'` -> keep `'PAID'` temporarily or backfill `'PAID'` -> `'CONFIRMED'` (with `paymentStatus = 'PAID'`) and `'FULFILLED'` -> `'DELIVERED'` after updating UI status badges.
  - Backfill `Customer` records by grouping `(storeId, customerPhone)` from existing `Order` rows and linking `Order.customerId`.
  - Change `Order.orderNumber` global unique constraint to `@@unique([storeId, orderNumber])`.

### M07 — GST Invoicing (`TaxSettings`, `Invoice`, `CreditNote`, `InvoiceSequence`)
- **New Structure:** Create `TaxSettings`, `InvoiceSequence`, `Invoice`, `InvoiceLine`, `CreditNote`; expand `OrderItem` with HSN/GST snapshot fields (`0` default for historical items).
- **Backfill:** Initialize default `TaxSettings` row (`pricesIncludeTax = true`, `isCompositionScheme = false`) for existing stores when merchant first enters tax/onboarding settings.

### M08 — Storefront Content (`ThemeSection`, `Menu`, `Page`, `Review` Moderation)
- **New Structure:** Add `ThemeSection`, `Menu`, `MenuItem`, `Page`, `ContactSubmission`; add `draftTheme` on `Store`; add `storeId`, `customerId`, `isApproved` (default `true` for existing reviews!), `isVerifiedBuyer`, `images` on `Review`.
- **Backfill:**
  ```sql
  UPDATE "Review" r SET "storeId" = p."storeId", "isApproved" = true FROM "Product" p WHERE r."productId" = p."id";
  ```
  Seed default `ThemeSection` rows (`HERO`, `FEATURED_PRODUCTS`) for existing stores so existing storefronts look unchanged when section rendering goes live.

### M09 — Notifications, Marketing v2, Funnel & Super-Admin
- **New Structure:** Add `NotificationSetting`, `NotificationTemplate`, `NotificationLog`, `NewsletterSubscriber`, `AnalyticsEvent`, `AdminUser`, `AdminAuditLog`, `ImpersonationSession`, `PlatformAnnouncement`, `MerchantSupportNote`; expand `Discount` with rule fields (`isAutomatic`, `minOrderInPaise`, `maxDiscountInPaise`, `usageLimitTotal`, `usageLimitPerCustomer`, `firstOrderOnly`, `startsAt`, `usageCount`).

### M10 — Contraction / Cleanup Migration (Post-Launch Stabilization)
- **Precondition:** All old read paths removed and verified in production for >= 14 days.
- **Changes:** Drop deprecated `Store.customDomain`, `Store.domainStatus`, `Store.domainVerificationToken`, `ProductVariant.optionName`, `ProductVariant.optionValue`, `ProductVariant.priceAdjustmentInPaise`, `Product.isActive`.
