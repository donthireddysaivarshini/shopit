-- M04: Billing Plans with Entitlements, Razorpay Subscriptions, PlanCoupons & BillingInvoices

-- AlterTable
ALTER TABLE "Plan" ADD COLUMN     "entitlements" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "razorpayPlanMonthlyId" TEXT,
ADD COLUMN     "razorpayPlanYearlyId" TEXT,
ADD COLUMN     "yearlyPriceInPaise" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "PolicyPage" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "StoreProfile" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "Subscription" ADD COLUMN     "billingCycle" TEXT NOT NULL DEFAULT 'MONTHLY',
ADD COLUMN     "cancelAtPeriodEnd" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "graceEndsAt" TIMESTAMP(3),
ADD COLUMN     "provider" TEXT NOT NULL DEFAULT 'MOCK',
ADD COLUMN     "providerCustomerId" TEXT,
ADD COLUMN     "providerSubscriptionId" TEXT,
ADD COLUMN     "trialEndsAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "PlanCoupon" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "discountPercent" INTEGER NOT NULL,
    "maxRedemptions" INTEGER,
    "redeemedCount" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlanCoupon_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BillingInvoice" (
    "id" TEXT NOT NULL,
    "invoiceNumber" TEXT NOT NULL,
    "subscriptionId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "planKey" TEXT NOT NULL,
    "billingCycle" TEXT NOT NULL,
    "subtotalInPaise" INTEGER NOT NULL,
    "discountInPaise" INTEGER NOT NULL DEFAULT 0,
    "gstInPaise" INTEGER NOT NULL,
    "cgstInPaise" INTEGER NOT NULL DEFAULT 0,
    "sgstInPaise" INTEGER NOT NULL DEFAULT 0,
    "igstInPaise" INTEGER NOT NULL DEFAULT 0,
    "totalInPaise" INTEGER NOT NULL,
    "couponCode" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PAID',
    "providerPaymentId" TEXT,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BillingInvoice_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PlanCoupon_code_key" ON "PlanCoupon"("code");

-- CreateIndex
CREATE UNIQUE INDEX "BillingInvoice_invoiceNumber_key" ON "BillingInvoice"("invoiceNumber");

-- CreateIndex
CREATE INDEX "BillingInvoice_storeId_issuedAt_idx" ON "BillingInvoice"("storeId", "issuedAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "Subscription_providerSubscriptionId_key" ON "Subscription"("providerSubscriptionId");

-- AddForeignKey
ALTER TABLE "BillingInvoice" ADD CONSTRAINT "BillingInvoice_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillingInvoice" ADD CONSTRAINT "BillingInvoice_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Safe Backfill: upgrade legacy "basic" plan to "starter" (if "starter" doesn't exist yet) and seed Starter / Growth / Pro entitlements
UPDATE "Plan"
SET
  "key" = 'starter',
  "name" = 'Starter',
  "priceInPaise" = 49900,
  "yearlyPriceInPaise" = 479000,
  "features" = '["Up to 50 products","1 owner seat","Free *.shopit.app subdomain","30-day analytics","Razorpay & PhonePe checkout"]'::jsonb,
  "entitlements" = '{"maxProducts":50,"maxStaff":1,"customDomain":false,"analyticsHistoryDays":30,"whatsappNotifications":false,"removePoweredBy":false}'::jsonb
WHERE "key" = 'basic'
  AND NOT EXISTS (SELECT 1 FROM "Plan" p2 WHERE p2."key" = 'starter');

INSERT INTO "Plan" ("id", "key", "name", "priceInPaise", "yearlyPriceInPaise", "billingInterval", "features", "entitlements")
VALUES (
  'plan_growth_default',
  'growth',
  'Growth',
  99900,
  959000,
  'MONTHLY',
  '["Up to 500 products","Up to 5 team members","Custom domain + SSL","WhatsApp order alerts","365-day analytics"]'::jsonb,
  '{"maxProducts":500,"maxStaff":5,"customDomain":true,"analyticsHistoryDays":365,"whatsappNotifications":true,"removePoweredBy":false}'::jsonb
)
ON CONFLICT ("key") DO UPDATE SET
  "name" = EXCLUDED."name",
  "priceInPaise" = EXCLUDED."priceInPaise",
  "yearlyPriceInPaise" = EXCLUDED."yearlyPriceInPaise",
  "features" = EXCLUDED."features",
  "entitlements" = EXCLUDED."entitlements";

UPDATE "Plan"
SET
  "name" = 'Pro',
  "priceInPaise" = 199900,
  "yearlyPriceInPaise" = 1919000,
  "features" = '["Unlimited products","Up to 25 team members","Custom domain + SSL","Remove Powered by Shopit","Priority support & 3-year analytics"]'::jsonb,
  "entitlements" = '{"maxProducts":100000,"maxStaff":25,"customDomain":true,"analyticsHistoryDays":1095,"whatsappNotifications":true,"removePoweredBy":true}'::jsonb
WHERE "key" = 'pro';

-- Backfill subscriptions for existing stores missing one
INSERT INTO "Subscription" ("id", "storeId", "planId", "status", "provider", "billingCycle", "trialEndsAt", "currentPeriodEnd", "createdAt", "updatedAt")
SELECT
  'sub_bf_' || s."id",
  s."id",
  (SELECT "id" FROM "Plan" WHERE "key" = 'growth' LIMIT 1),
  CASE WHEN s."status" = 'ACTIVE' THEN 'ACTIVE'::"SubscriptionStatus" ELSE 'TRIALING'::"SubscriptionStatus" END,
  'MOCK',
  'MONTHLY',
  CASE WHEN s."status" = 'ACTIVE' THEN NULL ELSE NOW() + INTERVAL '14 days' END,
  NOW() + INTERVAL '30 days',
  NOW(),
  NOW()
FROM "Store" s
WHERE NOT EXISTS (
  SELECT 1 FROM "Subscription" sub WHERE sub."storeId" = s."id"
)
AND EXISTS (SELECT 1 FROM "Plan" WHERE "key" = 'growth');
