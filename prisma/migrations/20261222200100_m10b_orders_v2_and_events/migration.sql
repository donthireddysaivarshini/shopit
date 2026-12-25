-- M10b: Orders v2 metadata columns, OrderEvent audit timeline, and safe idempotent backfill

-- AlterTable
ALTER TABLE "MerchantIntegration" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "codFeeInPaise" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "courierName" TEXT,
ADD COLUMN     "notes" TEXT,
ADD COLUMN     "paymentMethod" TEXT NOT NULL DEFAULT 'PHONEPE',
ADD COLUMN     "paymentStatus" TEXT NOT NULL DEFAULT 'PENDING',
ADD COLUMN     "shippingInPaise" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "source" TEXT NOT NULL DEFAULT 'STOREFRONT',
ADD COLUMN     "trackingNumber" TEXT;

-- AlterTable
ALTER TABLE "Refund" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- CreateTable
CREATE TABLE "OrderEvent" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "fromStatus" TEXT,
    "toStatus" TEXT,
    "message" TEXT NOT NULL,
    "actorUserId" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OrderEvent_orderId_createdAt_idx" ON "OrderEvent"("orderId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "OrderEvent_storeId_type_createdAt_idx" ON "OrderEvent"("storeId", "type", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "Order_storeId_trackingNumber_idx" ON "Order"("storeId", "trackingNumber");

-- AddForeignKey
ALTER TABLE "OrderEvent" ADD CONSTRAINT "OrderEvent_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderEvent" ADD CONSTRAINT "OrderEvent_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Safe idempotent backfill: sync paymentStatus / paymentMethod from existing Order + Payment rows
UPDATE "Order" o
SET "paymentStatus" = CASE
  WHEN o."status" IN ('PAID', 'FULFILLED', 'CONFIRMED', 'READY_TO_SHIP', 'SHIPPED', 'DELIVERED') THEN 'PAID'
  WHEN o."status" = 'FAILED' THEN 'FAILED'
  WHEN o."status" = 'REFUNDED' THEN 'REFUNDED'
  ELSE 'PENDING'
END;

UPDATE "Order" o
SET "paymentMethod" = COALESCE(sub."provider", o."paymentMethod")
FROM (
  SELECT DISTINCT ON ("orderId") "orderId", "provider"
  FROM "Payment"
  WHERE "orderId" IS NOT NULL AND "provider" IS NOT NULL
  ORDER BY "orderId", "createdAt" DESC
) sub
WHERE o."id" = sub."orderId";

INSERT INTO "OrderEvent" ("id", "orderId", "storeId", "type", "toStatus", "message", "createdAt")
SELECT
  'evt_init_' || o."id",
  o."id",
  o."storeId",
  'CREATED',
  o."status"::TEXT,
  'Order created',
  o."createdAt"
FROM "Order" o
WHERE NOT EXISTS (
  SELECT 1 FROM "OrderEvent" e WHERE e."orderId" = o."id" AND e."type" = 'CREATED'
);
