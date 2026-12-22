# 04 — Target Database Design

**Engine:** PostgreSQL 16 + Prisma 7 (`@prisma/adapter-pg`)  
**Money Convention:** All monetary values stored as `Int` in **paise** (INR minor unit). Tax rates stored in **basis points** (`gstRateBps`, e.g., `1800` = 18.00%) or `Int` percent (`0, 5, 12, 18, 28`) to prevent floating-point rounding bugs.  
**Tenancy Rule:** Every store-scoped table carries `storeId` directly (or derives it via a non-nullable parent with `storeId` verified in DAL) and uses composite indexes beginning with `(storeId, ...)`.

---

## 1. Target Entity-Relationship Diagram

```mermaid
erDiagram
    User ||--o{ StoreMember : belongs_to
    Store ||--o{ StoreMember : has_staff
    Store ||--o{ StoreInvite : invites
    Store ||--o{ ActivityLog : logs

    Store ||--|| TaxSettings : tax_config
    Store ||--o{ Domain : routes
    Store ||--|| Subscription : billed_via
    Plan ||--o{ Subscription : defines
    Subscription ||--o{ BillingInvoice : generates

    Store ||--o{ MerchantIntegration : configures
    MerchantIntegration ||--o{ WebhookEventLog : receives

    Store ||--o{ Category : organizes
    Store ||--o{ Collection : curates
    Store ||--o{ Product : sells
    Product ||--o{ ProductOption : defines
    ProductOption ||--o{ ProductOptionValue : contains
    Product ||--o{ ProductVariant : combinations
    Product ||--o{ ProductFaq : explains
    SizeChart ||--o{ Product : sizes

    Store ||--o{ Customer : has_shoppers
    Customer ||--o{ CustomerAddress : saves
    Store ||--o{ Cart : holds
    Cart ||--o{ CartItem : contains
    Store ||--o{ AbandonedCart : recovers

    Store ||--o{ Order : receives
    Customer ||--o{ Order : places
    Order ||--o{ OrderItem : line_items
    Order ||--o{ StockReservation : locks
    Order ||--o{ Payment : paid_by
    Payment ||--o{ Refund : refunded_by
    Order ||--o{ Shipment : shipped_via
    Shipment ||--o{ ShipmentEvent : tracks
    Order ||--o{ ReturnRequest : returns
    Order ||--o{ OrderEvent : timeline
    Order ||--o{ Invoice : billed_by
    Invoice ||--o{ InvoiceLine : lines
    Invoice ||--o{ CreditNote : credited_by
    Store ||--o{ InvoiceSequence : numbers

    Store ||--o{ NotificationSetting : prefs
    Store ||--o{ NotificationTemplate : templates
    Store ||--o{ NotificationLog : audit
```

---

## 2. Core Model Specifications

### A. Identity, Staff & Multi-Tenancy

#### 1. `User` (Platform Merchant & Staff Users)
- **Purpose:** Global identity for store owners and invited staff (Auth.js v5).
- **Fields:** `id` (cuid PK), `name`, `email` (`unique`), `emailVerified?`, `phone?` (`unique`), `phoneVerifiedAt?`, `passwordHash?` *(sensitive)*, `image?`, `sessionVersion` (`Int @default(1)` — incremented on password reset or staff revocation for <1m invalidation), `failedLoginAttempts` (`Int @default(0)`), `lockedUntil?`, `twoFactorEnabled` (`Boolean @default(false)`), `createdAt`, `updatedAt`.
- **Relations:** `accounts[]`, `sessions[]`, `memberships[]` (`StoreMember`), `ownedStores[]` (`Store` legacy alias during transition), `activityLogs[]`.
- **Deletion:** Soft-anonymize or `Restrict` if sole `OWNER` of an active store.

#### 2. `OtpChallenge` (Auth, Shopper Login, 2FA, COD Verification)
- **Purpose:** Unified, rate-limited OTP verification across merchant login/2FA, shopper OTP login (`SHO-01`), and COD confirmation.
- **Fields:** `id`, `purpose` (`MERCHANT_LOGIN|MERCHANT_VERIFY|MERCHANT_2FA|SHOPPER_LOGIN|COD_CONFIRM`), `target` (normalized `+91...` phone or email), `storeId?`, `codeHash` *(sensitive: SHA-256/HMAC of 6-digit OTP)*, `attempts` (`Int @default(0)`), `maxAttempts` (`Int @default(5)`), `expiresAt`, `consumedAt?`, `createdAt`.
- **Indexes:** `@@index([target, purpose, storeId, createdAt])`, `@@index([expiresAt])`.

#### 3. `Store` (Tenant Root)
- **Purpose:** Represents an independent merchant storefront.
- **Key Fields:**
  - `id` (cuid PK), `ownerId` (retained temporarily during migration, superseded by `StoreMember`), `name`, `subdomain` (`unique`), `templateId` (FK -> `Template`, `Restrict`).
  - `status` (`StoreStatus`: `DRAFT|ACTIVE|SUSPENDED|CLOSED_GRACE`), `businessCategory?`, `onboardingStep` (`Int @default(1)`), `onboardingCompletedAt?`, `launchedAt?`.
  - `theme` (`Json`), `draftTheme?` (`Json` — for split-screen live preview before Publish!), `productCardStyle`, `customFields` (`Json`), `maintenanceMode` (`Boolean @default(false)`), `maintenanceMessage?`, `previewPasswordHash?` *(sensitive)*.
  - `whatsappNumber?`, `ga4MeasurementId?`, `gtmContainerId?`, `metaPixelId?`.
  - `createdAt`, `updatedAt`.
- **Deletion:** Never hard-deleted while financial/invoice records exist (`Restrict` on `Order`, `Invoice`, `Subscription`); soft-archive / GDPR anonymize via admin policy.

#### 4. `StoreMember` & `StoreInvite`
- **Purpose:** Replaces single `Store.ownerId` with RBAC (`OWNER`, `MANAGER`, `ORDER_STAFF`, `CATALOG_STAFF`).
- **`StoreMember` Fields:** `id`, `storeId` (FK `Cascade`), `userId` (FK `Cascade`), `role` (`StoreRole`), `isActive` (`Boolean @default(true)`), `createdAt`, `updatedAt`.
- **Constraints & Indexes:** `@@unique([storeId, userId])`, `@@index([userId, isActive])`.
- **`StoreInvite` Fields:** `id`, `storeId` (FK `Cascade`), `email`, `phone?`, `role`, `tokenHash` (`unique` *(sensitive)*), `invitedByUserId`, `expiresAt`, `acceptedAt?`, `revokedAt?`, `createdAt`.
- **Indexes:** `@@unique([storeId, email])` (for pending/active invite guard or partial index in SQL), `@@index([expiresAt])`.

#### 5. `Domain`
- **Purpose:** Decouples custom domains from `Store` to support `apex` + `www` per store, registrar guides, SSL state, and 301 primary redirects (`DOM-01`..`DOM-08`).
- **Fields:** `id`, `storeId` (FK `Cascade`), `hostname` (`unique`, lowercase normalized), `isPrimary` (`Boolean @default(false)`), `verificationToken` (`String`), `status` (`DomainStatus`: `PENDING|VERIFIED|FAILED`), `sslStatus` (`SslStatus`: `PENDING|ACTIVE|ERROR`), `registrarHint?`, `dnsChecks` (`Json` — `{ aOk, cnameOk, txtOk, errors[] }`), `lastCheckedAt?`, `verifiedAt?`, `createdAt`, `updatedAt`.
- **Indexes & Constraints:** `@@index([storeId, isPrimary])`, `@@index([hostname, status])`.
- **Query Pattern:** `GET /api/internal/domain-allowed?domain=X` & `src/proxy.ts` query `Domain` joined with `Store.status`, cached in Redis (`60s` TTL).

---

### B. SaaS Billing & Feature Gating (Shopit Revenue)

#### 6. `Plan`
- **Fields:** `id`, `key` (`unique`: `starter|growth|pro`), `name`, `monthlyPriceInPaise`, `yearlyPriceInPaise`, `razorpayMonthlyPlanId?`, `razorpayYearlyPlanId?`, `entitlements` (`Json` — structured schema: `{ maxProducts, maxStaff, customDomain, removeBranding, paymentGatewaysLimit, shippingProvidersLimit, bulkCsv, productFeeds, abandonedCartChannels, analyticsTier }`), `displayFeatures` (`Json`), `isActive` (`Boolean @default(true)`), `sortOrder` (`Int @default(0)`).

#### 7. `Subscription`
- **Fields:** `id`, `storeId` (`unique`, FK `Restrict`), `planId` (FK `Restrict`), `pendingPlanId?` (for scheduled end-of-period downgrade), `status` (`TRIALING|PENDING|ACTIVE|PAST_DUE|HALTED|CANCELLED|COMPLETED`), `billingInterval` (`MONTHLY|YEARLY`), `provider` (`RAZORPAY|MOCK`), `razorpaySubscriptionId?` (`unique`), `razorpayCustomerId?`, `trialEndsAt?`, `currentPeriodStart?`, `currentPeriodEnd?`, `gracePeriodEndsAt?`, `cancelAtPeriodEnd` (`Boolean @default(false)`), `createdAt`, `updatedAt`.
- **Indexes:** `@@index([status, trialEndsAt])`, `@@index([status, currentPeriodEnd])`, `@@index([status, gracePeriodEndsAt])`.

#### 8. `BillingInvoice` & `PlanCoupon`
- **`BillingInvoice`:** `id`, `subscriptionId` (FK `Restrict`), `storeId` (FK `Restrict`), `invoiceNumber` (`unique`), `amountInPaise`, `taxInPaise`, `totalInPaise`, `razorpayPaymentId?`, `pdfUrl?`, `status` (`ISSUED|PAID|VOID`), `issuedAt`.
- **`PlanCoupon`:** `id`, `code` (`unique`), `discountType` (`PERCENT|FIXED`), `value`, `maxRedemptions?`, `redemptionCount`, `expiresAt?`, `isActive`.

---

### C. BYO Integrations & Webhook Infrastructure

#### 9. `MerchantIntegration`
- **Purpose:** Stores encrypted per-store BYO credentials for Payment, Shipping, and Messaging providers (`INT-01`..`INT-08`).
- **Fields:** `id`, `storeId` (FK `Cascade`), `category` (`PAYMENT|SHIPPING|MESSAGING`), `provider` (`RAZORPAY|PHONEPE|CASHFREE|COD|DELHIVERY|SHIPROCKET|SELF_SHIP|SMTP|MSG91|WHATSAPP`), `mode` (`TEST|LIVE`), `isEnabled` (`Boolean @default(false)`), `isDefault` (`Boolean @default(false)`), `encryptedCredentials` (`String` *(sensitive: AES-256-GCM ciphertext JSON)*), `keyVersion` (`Int @default(1)`), `credentialMask` (`Json` — non-secret last-4 hints e.g. `{ keyIdLast4: "9f2a" }`), `encryptedWebhookSecret?` *(sensitive)*, `webhookToken` (`String` — store-unique URL token), `config` (`Json` — non-secret settings like COD min/max/fee, warehouse name), `status` (`NOT_CONNECTED|TEST_MODE|LIVE|ERROR`), `consecutiveFailures` (`Int @default(0)`), `lastTestedAt?`, `lastError?`, `createdAt`, `updatedAt`.
- **Constraints & Indexes:** `@@unique([storeId, provider])`, `@@index([storeId, category, isEnabled])`.
- **Security Rule:** `encryptedCredentials` and `encryptedWebhookSecret` are **excluded from all default Prisma queries/DTOs** and decrypted only inside server-side adapter execution (`src/lib/payments/`, `shipping/`, `notifications/`).

#### 10. `WebhookEventLog`
- **Purpose:** Cryptographic replay/idempotency guard + admin retry queue monitor (`BIL-04`, `ADM-11`).
- **Fields:** `id`, `storeId?` (FK `SetNull`), `provider`, `eventId` (gateway event ID or deterministic SHA-256 hash of payload+txnId), `eventType`, `status` (`RECEIVED|PROCESSED|FAILED|IGNORED`), `payload` (`Json`), `errorMessage?`, `receivedAt`, `processedAt?`.
- **Constraints:** `@@unique([provider, storeId, eventId])` (with empty/sentinel `storeId` `"PLATFORM"` for Shopit's own Razorpay billing webhooks so null uniqueness doesn't allow duplicates in Postgres!).
- **Indexes:** `@@index([status, receivedAt])`.

---

### D. Catalog, Variant Matrix & Merchandising

#### 11. `Category` & `Collection`
- **`Category`:** Add `parentId?` (self-relation for 2-level hierarchy, `SetNull`), `imageUrl?`, `description?`, `sortOrder` (`Int @default(0)`). `@@unique([storeId, slug])`, `@@index([storeId, parentId])`.
- **`Collection`:** `id`, `storeId` (FK `Cascade`), `title`, `slug`, `type` (`MANUAL|AUTOMATIC`), `rulesJson?` (`Json` — tag/price/category rules), `imageUrl?`, `seoTitle?`, `seoDescription?`, `createdAt`, `updatedAt`. `@@unique([storeId, slug])`.
- **`ProductCollection`:** `collectionId`, `productId`, `sortOrder`. `@@id([collectionId, productId])`.

#### 12. `Product`
- **Updated Fields:** `id`, `storeId` (FK `Cascade`), `name`, `slug`, `description`, `status` (`ProductStatus`: `DRAFT|ACTIVE|ARCHIVED`), `priceInPaise`, `compareAtPriceInPaise?` (MRP), `costPriceInPaise?` *(private — never serialize to storefront!)*, `images` (`Json` array of `{ url, alt, key }` up to 10), `videoUrl?`, `inventory` (`Int @default(0)`), `trackInventory` (`Boolean @default(true)`), `lowStockThreshold` (`Int @default(5)`), `continueSellingOutOfStock` (`Boolean @default(false)`), `hsnCode?`, `gstRateBps` (`Int @default(0)`), `taxInclusive` (`Boolean @default(true)`), `weightGrams?`, `dimensionsJson?`, `vendor?`, `tags` (`String[]`), `isSample` (`Boolean @default(false)`), `customFields` (`Json`), `categoryId?` (FK `SetNull`), `sizeChartId?` (FK `SetNull`), `seoTitle?`, `seoDescription?`, `ogImageUrl?`, `deletedAt?` (soft delete to protect order history!), `createdAt`, `updatedAt`.
- **Indexes:** `@@unique([storeId, slug])`, `@@index([storeId, status, createdAt(sort: Desc)])`, `@@index([storeId, categoryId])`, GIN index on `tags` and `customFields` via custom SQL migration.

#### 13. `ProductOption`, `ProductOptionValue` & `ProductVariant` (3-Option Matrix)
- **`ProductOption`:** `id`, `productId` (FK `Cascade`), `name` (e.g., `"Size"`), `position` (`Int`, 1–3). `@@unique([productId, name])`.
- **`ProductOptionValue`:** `id`, `optionId` (FK `Cascade`), `value` (e.g., `"M"`), `position` (`Int`). `@@unique([optionId, value])`.
- **`ProductVariant`:** `id`, `productId` (FK `Cascade`), `title` (e.g., `"M / Black"`), `optionKey` (canonical sorted key `"Size:M|Color:Black"`), `optionValuesJson` (`Json`), `priceInPaise` (absolute, replacing relative adjustment!), `compareAtPriceInPaise?`, `costPriceInPaise?` *(private)*, `sku?`, `barcode?`, `inventory` (`Int @default(0)`), `weightGrams?`, `imageUrl?`, `sortOrder`, `isActive` (`Boolean @default(true)`), `createdAt`, `updatedAt`.
- **Constraints & Indexes:** `@@unique([productId, optionKey])`, `@@index([productId, isActive])`, `@@index([sku])`.

#### 14. `SizeChart`, `ProductFaq`, `SlugRedirect`
- **`SizeChart`:** `id`, `storeId` (FK `Cascade`), `name`, `unit` (`CM|IN`), `tableJson` (`Json`), `notes?`.
- **`ProductFaq`:** `id`, `productId` (FK `Cascade`), `question`, `answer`, `sortOrder`.
- **`SlugRedirect`:** `id`, `storeId` (FK `Cascade`), `entityType` (`PRODUCT|CATEGORY|COLLECTION|PAGE`), `oldPath`, `newPath`, `createdAt`. `@@unique([storeId, oldPath])`.

---

### E. Shoppers, Carts & Stock Reservations

#### 15. `Customer` & `CustomerAddress`
- **Purpose:** Per-store shopper account (`SHO-01`, `ANA-04`). Strictly tenant-scoped (`storeId + phone`).
- **`Customer` Fields:** `id`, `storeId` (FK `Cascade`), `phone`, `name?`, `email?`, `marketingOptIn` (`Boolean @default(true)`), `unsubscribedAt?`, `tags` (`String[]`), `totalOrders` (`Int @default(0)`), `totalSpentInPaise` (`Int @default(0)`), `lastOrderAt?`, `createdAt`, `updatedAt`.
- **Constraints:** `@@unique([storeId, phone])`, `@@index([storeId, email])`.
- **`CustomerAddress` Fields:** `id`, `customerId` (FK `Cascade`), `storeId` (FK `Cascade`), `name`, `phone`, `line1`, `line2?`, `city`, `state`, `pincode`, `isDefault`, `createdAt`.

#### 16. `Cart`, `CartItem` & `AbandonedCart`
- **`Cart`:** `id`, `storeId` (FK `Cascade`), `customerId?` (FK `SetNull`), `guestTokenHash?` (`unique` *(sensitive)*), `discountCode?`, `expiresAt`, `createdAt`, `updatedAt`. `@@index([storeId, customerId])`.
- **`CartItem`:** `id`, `cartId` (FK `Cascade`), `productId` (FK `Cascade`), `variantId?` (FK `Cascade`), `quantity` (`Int`), `unitPriceSnapshotInPaise`. `@@unique([cartId, productId, variantId])`. *(Note: store NULL variantId via empty sentinel or partial unique index so duplicate base products aren't created in Postgres!)*
- **`AbandonedCart`:** `id`, `storeId` (FK `Cascade`), `cartId?` (FK `SetNull`), `customerId?`, `contactPhone?`, `contactEmail?`, `itemsSnapshot` (`Json`), `subtotalInPaise`, `recoveryTokenHash` (`unique`), `step1SentAt?`, `step2SentAt?`, `recoveredOrderId?`, `status` (`OPEN|RECOVERED|UNSUBSCRIBED|EXPIRED`), `createdAt`, `updatedAt`. `@@index([storeId, status, createdAt])`.

#### 17. `StockReservation`
- **Purpose:** Prevents overselling during the 10-minute checkout window (`SHO-10`).
- **Fields:** `id`, `storeId` (FK `Cascade`), `orderId` (FK `Cascade`), `productId` (FK `Cascade`), `variantId?` (FK `Cascade`), `quantity` (`Int`), `status` (`ACTIVE|CONSUMED|RELEASED`), `expiresAt`, `createdAt`.
- **Indexes:** `@@index([productId, variantId, status, expiresAt])`, `@@index([orderId])`.

---

### F. Orders, Payments, Refunds, Fulfilment & Returns

#### 18. `Order` & `OrderItem` & `OrderEvent`
- **`Order` Fields:**
  - `id`, `storeId` (FK `Restrict`), `customerId?` (FK `SetNull`), `orderNumber` (`String`), `status` (`OrderStatus`: `PENDING_PAYMENT|CONFIRMED|READY_TO_SHIP|SHIPPED|OUT_FOR_DELIVERY|DELIVERED|CANCELLED|RTO|RETURN_REQUESTED|RETURNED|REFUNDED|FAILED`).
  - `paymentMethod` (`PREPAID|COD`), `paymentStatus` (`PENDING|PAID|PARTIALLY_REFUNDED|REFUNDED|FAILED`), `codOtpVerified` (`Boolean @default(false)`).
  - `customerName`, `customerEmail`, `customerPhone`, `shippingAddress` (`Json`), `billingAddress?` (`Json`), `buyerGstin?`.
  - `subtotalInPaise`, `discountCode?`, `discountInPaise`, `shippingFeeInPaise`, `codFeeInPaise`, `taxTotalInPaise`, `isTaxInclusive` (`Boolean @default(true)`), `totalInPaise`.
  - `merchantNotes?`, `cancelReason?`, `cancelledAt?`, `confirmedAt?`, `createdAt`, `updatedAt`.
- **Constraints & Indexes:** `@@unique([storeId, orderNumber])`, `@@index([storeId, status, createdAt(sort: Desc)])`, `@@index([storeId, customerPhone])`, `@@index([storeId, customerId])`.
- **`OrderItem` Fields:** `id`, `orderId` (FK `Cascade`), `productId?` (FK **`SetNull`** — fixes product deletion blocker!), `variantId?` (FK `SetNull`), `skuSnapshot?`, `productNameSnapshot`, `variantLabelSnapshot?`, `hsnCodeSnapshot?`, `gstRateBpsSnapshot`, `unitPriceInPaiseSnapshot`, `taxableValueInPaise`, `cgstInPaise`, `sgstInPaise`, `igstInPaise`, `quantity`, `fulfilledQuantity` (`Int @default(0)`).
- **`OrderEvent`:** `id`, `orderId` (FK `Cascade`), `storeId` (FK `Cascade`), `actorType` (`MERCHANT|SHOPPER|SYSTEM|WEBHOOK`), `actorId?`, `eventType`, `message`, `metadata?` (`Json`), `createdAt`. `@@index([orderId, createdAt])`.

#### 19. `Payment` & `Refund`
- **`Payment` Fields:** `id`, `storeId?` (FK `Restrict`), `purpose` (`SUBSCRIPTION|STOREFRONT_ORDER`), `provider` (`RAZORPAY|PHONEPE|CASHFREE|COD|MOCK`), `status` (`INITIATED|PENDING|SUCCESS|FAILED`), `amountInPaise`, `merchantTransactionId` (`unique`), `providerOrderId?`, `providerPaymentId?`, `subscriptionId?` (FK `SetNull`), `orderId?` (FK `Restrict`), `rawResponse?` (`Json`), `verifiedAt?`, `createdAt`, `updatedAt`.
- **Indexes:** `@@index([storeId, status, createdAt])`, `@@index([status, createdAt])` (for 15m reconciliation), `@@index([providerOrderId])`.
- **`Refund` Fields:** `id`, `storeId` (FK `Restrict`), `orderId` (FK `Restrict`), `paymentId` (FK `Restrict`), `returnRequestId?` (FK `SetNull`), `provider` (`RAZORPAY|PHONEPE|CASHFREE|COD_MANUAL`), `providerRefundId?`, `amountInPaise`, `reason`, `manualReference?`, `status` (`INITIATED|PROCESSED|FAILED`), `initiatedByUserId?`, `processedAt?`, `createdAt`. `@@index([orderId])`.

#### 20. `Shipment`, `ShipmentEvent` & `ReturnRequest`
- **`Shipment`:** `id`, `storeId` (FK `Restrict`), `orderId` (FK `Restrict`), `provider` (`DELHIVERY|SHIPROCKET|SELF_SHIP`), `courierName?`, `awb?`, `providerShipmentId?`, `labelUrl?`, `manifestUrl?`, `pickupScheduledAt?`, `weightGrams`, `dimensionsJson`, `status` (`BOOKED|PICKED_UP|IN_TRANSIT|OUT_FOR_DELIVERY|DELIVERED|RTO_INITIATED|RTO_DELIVERED|CANCELLED`), `trackingUrl?`, `codRemitted` (`Boolean @default(false)`), `codRemittanceRef?`, `createdAt`, `updatedAt`. `@@index([storeId, status])`, `@@index([awb])`, `@@index([orderId])`.
- **`ShipmentEvent`:** `id`, `shipmentId` (FK `Cascade`), `status`, `location?`, `remarks?`, `occurredAt`, `raw?` (`Json`). `@@index([shipmentId, occurredAt])`.
- **`ReturnRequest`:** `id`, `storeId` (FK `Restrict`), `orderId` (FK `Restrict`), `type` (`RETURN|EXCHANGE`), `reason`, `description?`, `evidenceImages` (`String[]`), `status` (`REQUESTED|APPROVED|REJECTED|PICKUP_SCHEDULED|RECEIVED|REFUNDED|CLOSED`), `reverseAwb?`, `resolutionNote?`, `createdAt`, `updatedAt`.

---

### G. GST Invoicing & Tax Settings

#### 21. `TaxSettings` & `InvoiceSequence`
- **`TaxSettings`:** `id`, `storeId` (`unique`, FK `Cascade`), `legalName`, `pan?`, `gstin?`, `registeredStateCode` (`String` 2-char/2-digit), `registeredAddress` (`Json`), `invoicePrefix` (`String @default("INV")`), `creditNotePrefix` (`String @default("CN")`), `signatureUrl?`, `pricesIncludeTax` (`Boolean @default(true)`), `isCompositionScheme` (`Boolean @default(false)`), `taxOnShipping` (`Boolean @default(true)`), `invoiceTrigger` (`ON_CONFIRMATION|ON_SHIPMENT`).
- **`InvoiceSequence`:** `id`, `storeId` (FK `Cascade`), `financialYear` (e.g., `"2026-27"`), `docType` (`INVOICE|CREDIT_NOTE`), `lastNumber` (`Int @default(0)`). `@@unique([storeId, financialYear, docType])`.

#### 22. `Invoice`, `InvoiceLine` & `CreditNote`
- **`Invoice`:** `id`, `storeId` (FK `Restrict`), `orderId` (`unique`, FK `Restrict`), `invoiceNumber`, `financialYear`, `docType` (`TAX_INVOICE|BILL_OF_SUPPLY`), `supplierSnapshot` (`Json`), `buyerSnapshot` (`Json`), `placeOfSupplyState`, `isInterState` (`Boolean`), `taxableTotalInPaise`, `cgstTotalInPaise`, `sgstTotalInPaise`, `igstTotalInPaise`, `grandTotalInPaise`, `pdfUrl?`, `issuedAt`. `@@unique([storeId, invoiceNumber])`, `@@index([storeId, issuedAt])`.
- **`InvoiceLine`:** `id`, `invoiceId` (FK `Cascade`), `description`, `hsnCode?`, `quantity`, `unitPriceInPaise`, `discountInPaise`, `taxableValueInPaise`, `gstRateBps`, `cgstInPaise`, `sgstInPaise`, `igstInPaise`, `lineTotalInPaise`.
- **`CreditNote`:** `id`, `storeId` (FK `Restrict`), `invoiceId` (FK `Restrict`), `refundId?` (`unique`, FK `SetNull`), `creditNoteNumber`, `financialYear`, `reason`, `taxableTotalInPaise`, `cgstTotalInPaise`, `sgstTotalInPaise`, `igstTotalInPaise`, `grandTotalInPaise`, `pdfUrl?`, `issuedAt`. `@@unique([storeId, creditNoteNumber])`.

---

### H. Storefront CMS, Notifications, Audit & Super-Admin

- **Storefront Content:** `ThemeSection` (`id`, `storeId`, `type`, `title?`, `config` Json, `sortOrder`, `isVisible`), `Menu` & `MenuItem` (header/footer, 1-level `parentId`), `Page` (About, Contact, FAQ, Policy pages), `ContactSubmission`, `Review` (add `storeId`, `customerId?`, `isApproved`, `isVerifiedBuyer`, `images`).
- **Notifications:** `NotificationSetting` (`@@unique([storeId, event, channel])`), `NotificationTemplate`, `NotificationLog` (`storeId`, `channel`, `event`, `recipient`, `status`, `attempts`, `providerMessageId?`, `error?`, `createdAt`; `@@index([storeId, createdAt])`).
- **Audit & Admin:**
  - `ActivityLog` (`id`, `storeId`, `actorUserId?`, `action`, `entityType`, `entityId?`, `diffJson?`, `ipAddress?`, `createdAt`; `@@index([storeId, createdAt(sort: Desc)])`, `@@index([storeId, actorUserId])`).
  - `AdminUser` (`id`, `email` `unique`, `passwordHash` *(sensitive)*, `role`: `SUPER_ADMIN|SUPPORT|FINANCE`, `totpSecretEncrypted` *(sensitive)*, `isActive`), `AdminAuditLog`, `ImpersonationSession`, `PlatformAnnouncement`, `MerchantSupportNote`.
  - `AnalyticsEvent` (`id`, `storeId`, `sessionId`, `eventType`: `VIEW_HOME|VIEW_PRODUCT|ADD_TO_CART|START_CHECKOUT|PURCHASE`, `productId?`, `city?`, `createdAt`; `@@index([storeId, eventType, createdAt])`).
