-- CreateEnum
CREATE TYPE "DiscountScope" AS ENUM ('ALL', 'COLLECTIONS', 'PRODUCTS');

-- CreateEnum
CREATE TYPE "DiscountEligibility" AS ENUM ('EVERYONE', 'SIGNED_IN', 'FIRST_ORDER');

-- DropIndex
DROP INDEX "Order_orderNumber_key";

-- AlterTable
ALTER TABLE "CartItem" ADD COLUMN     "seenPriceInPaise" INTEGER;

-- AlterTable
ALTER TABLE "Discount" ADD COLUMN     "appliesTo" "DiscountScope" NOT NULL DEFAULT 'ALL',
ADD COLUMN     "customerEligibility" "DiscountEligibility" NOT NULL DEFAULT 'EVERYONE',
ADD COLUMN     "title" TEXT,
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "billingAddress" JSONB,
ADD COLUMN     "customerNote" TEXT,
ADD COLUMN     "idempotencyKey" TEXT,
ADD COLUMN     "placedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "taxInPaise" INTEGER,
ADD COLUMN     "taxIncluded" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "OrderItem" ADD COLUMN     "discountInPaise" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "imageUrlSnapshot" TEXT,
ADD COLUMN     "mrpInPaiseSnapshot" INTEGER,
ADD COLUMN     "optionValuesSnapshot" JSONB,
ADD COLUMN     "skuSnapshot" TEXT,
ADD COLUMN     "slugSnapshot" TEXT,
ADD COLUMN     "taxInPaise" INTEGER,
ALTER COLUMN "gstRatePercentSnapshot" DROP NOT NULL,
ALTER COLUMN "gstRatePercentSnapshot" DROP DEFAULT;

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "taxClassKey" TEXT,
ALTER COLUMN "gstRatePercent" DROP NOT NULL,
ALTER COLUMN "gstRatePercent" DROP DEFAULT;

-- AlterTable
ALTER TABLE "Store" ADD COLUMN     "settings" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "TaxSettings" ADD COLUMN     "defaultGstRatePercent" INTEGER,
ADD COLUMN     "defaultTaxClassKey" TEXT;

-- CreateTable
CREATE TABLE "DiscountTarget" (
    "discountId" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,

    CONSTRAINT "DiscountTarget_pkey" PRIMARY KEY ("discountId","targetType","targetId")
);

-- CreateTable
CREATE TABLE "DiscountRedemption" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "discountId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "customerId" TEXT,
    "customerKey" TEXT NOT NULL,
    "amountInPaise" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DiscountRedemption_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DiscountRedemption_orderId_key" ON "DiscountRedemption"("orderId");

-- CreateIndex
CREATE INDEX "DiscountRedemption_discountId_customerKey_idx" ON "DiscountRedemption"("discountId", "customerKey");

-- CreateIndex
CREATE INDEX "DiscountRedemption_storeId_createdAt_idx" ON "DiscountRedemption"("storeId", "createdAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "Order_storeId_orderNumber_key" ON "Order"("storeId", "orderNumber");

-- CreateIndex
CREATE UNIQUE INDEX "Order_storeId_idempotencyKey_key" ON "Order"("storeId", "idempotencyKey");

-- AddForeignKey
ALTER TABLE "DiscountTarget" ADD CONSTRAINT "DiscountTarget_discountId_fkey" FOREIGN KEY ("discountId") REFERENCES "Discount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscountRedemption" ADD CONSTRAINT "DiscountRedemption_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscountRedemption" ADD CONSTRAINT "DiscountRedemption_discountId_fkey" FOREIGN KEY ("discountId") REFERENCES "Discount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscountRedemption" ADD CONSTRAINT "DiscountRedemption_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Existing data
UPDATE "Discount" SET "customerEligibility" = 'FIRST_ORDER' WHERE "firstOrderOnly";
UPDATE "Order" SET "placedAt" = "createdAt";
-- Earlier orders that used a code. Usage counters are not touched: they already include these orders.
INSERT INTO "DiscountRedemption" ("id", "storeId", "discountId", "orderId", "customerId", "customerKey", "amountInPaise", "createdAt")
SELECT 'dr_' || o."id", o."storeId", d."id", o."id", o."customerId", lower(btrim(o."customerEmail")), o."discountInPaise", o."createdAt"
FROM "Order" o JOIN "Discount" d ON d."storeId" = o."storeId" AND d."code" = o."discountCode"
WHERE o."status" NOT IN ('CANCELLED', 'FAILED') AND (o."paymentStatus" = 'PAID' OR o."paymentMethod" = 'COD');
