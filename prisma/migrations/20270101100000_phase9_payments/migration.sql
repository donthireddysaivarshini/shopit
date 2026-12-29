-- AlterTable
ALTER TABLE "MerchantIntegration" ADD COLUMN     "isDefault" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "lastErrorAt" TIMESTAMP(3),
ADD COLUMN     "lastWebhookAt" TIMESTAMP(3),
ADD COLUMN     "publicConfig" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "webhookToken" TEXT;

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "capturedAt" TIMESTAMP(3),
ADD COLUMN     "failureCode" TEXT,
ADD COLUMN     "failureMessage" TEXT,
ADD COLUMN     "isSurplus" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "method" TEXT;

-- AlterTable
ALTER TABLE "Refund" ADD COLUMN     "failureMessage" TEXT,
ADD COLUMN     "manualReference" TEXT,
ADD COLUMN     "method" TEXT NOT NULL DEFAULT 'GATEWAY',
ADD COLUMN     "processedAt" TIMESTAMP(3);

-- CreateIndex
CREATE UNIQUE INDEX "MerchantIntegration_webhookToken_key" ON "MerchantIntegration"("webhookToken");


-- Existing data
UPDATE "Payment" SET "capturedAt" = COALESCE("verifiedAt", "updatedAt") WHERE "status" = 'SUCCESS';
UPDATE "Refund" SET "processedAt" = "updatedAt" WHERE "status" = 'PROCESSED';
UPDATE "Refund" SET "method" = 'MANUAL' WHERE "provider" = 'COD';
-- Cash on delivery: an accepted order is confirmed; the money is a separate fact (ADR-019, §2.7).
INSERT INTO "OrderEvent" ("id", "orderId", "storeId", "type", "fromStatus", "toStatus", "message", "createdAt")
SELECT 'ev9_' || "id", "id", "storeId", 'STATUS_CHANGED', 'PENDING_PAYMENT', 'CONFIRMED', 'Cash on delivery orders are confirmed when they are placed.', CURRENT_TIMESTAMP
FROM "Order" WHERE "paymentMethod" = 'COD' AND "status" = 'PENDING_PAYMENT';
UPDATE "Order" SET "status" = 'CONFIRMED' WHERE "paymentMethod" = 'COD' AND "status" = 'PENDING_PAYMENT';
UPDATE "Order" SET "paymentStatus" = CASE
    WHEN "status" IN ('CANCELLED', 'FAILED') THEN 'UNPAID'
    WHEN "status" IN ('DELIVERED', 'RETURN_REQUESTED', 'RETURNED') OR "paymentStatus" = 'PAID' THEN 'COD_COLLECTED'
    ELSE 'COD_PENDING' END
WHERE "paymentMethod" = 'COD' AND "paymentStatus" <> 'REFUNDED';
UPDATE "Payment" p SET "status" = 'SUCCESS', "capturedAt" = COALESCE(p."capturedAt", o."updatedAt"), "verifiedAt" = COALESCE(p."verifiedAt", o."updatedAt")
FROM "Order" o WHERE p."orderId" = o."id" AND p."provider" = 'COD' AND o."paymentStatus" = 'COD_COLLECTED' AND p."status" <> 'SUCCESS';
