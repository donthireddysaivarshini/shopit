-- CreateEnum
CREATE TYPE "ReviewStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- DropIndex
DROP INDEX "Review_productId_createdAt_idx";

-- DropIndex
DROP INDEX "Review_productId_isApproved_createdAt_idx";

-- AlterTable
ALTER TABLE "Review" ADD COLUMN     "authorLocation" TEXT,
ADD COLUMN     "customerId" TEXT,
ADD COLUMN     "isFeatured" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "merchantRepliedAt" TIMESTAMP(3),
ADD COLUMN     "merchantReply" TEXT,
ADD COLUMN     "orderItemId" TEXT,
ADD COLUMN     "source" TEXT NOT NULL DEFAULT 'STOREFRONT',
ADD COLUMN     "status" "ReviewStatus" NOT NULL DEFAULT 'PENDING',
ADD COLUMN     "storeId" TEXT,
ADD COLUMN     "title" TEXT,
ALTER COLUMN "isApproved" SET DEFAULT false;

-- Reviews from before: the store of the product, and what was public stays public.
UPDATE "Review" r SET "storeId" = p."storeId", status = (CASE WHEN r."isApproved" THEN 'APPROVED' ELSE 'REJECTED' END)::"ReviewStatus" FROM "Product" p WHERE p.id = r."productId";
ALTER TABLE "Review" ALTER COLUMN "storeId" SET NOT NULL;

-- CreateTable
CREATE TABLE "ReviewMedia" (
    "id" TEXT NOT NULL,
    "reviewId" TEXT NOT NULL,
    "mediaId" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ReviewMedia_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ReviewMedia_mediaId_idx" ON "ReviewMedia"("mediaId");

-- CreateIndex
CREATE UNIQUE INDEX "ReviewMedia_reviewId_mediaId_key" ON "ReviewMedia"("reviewId", "mediaId");

-- CreateIndex
CREATE UNIQUE INDEX "Review_orderItemId_key" ON "Review"("orderItemId");

-- CreateIndex
CREATE INDEX "Review_productId_status_createdAt_idx" ON "Review"("productId", "status", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "Review_storeId_status_createdAt_idx" ON "Review"("storeId", "status", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "Review_customerId_idx" ON "Review"("customerId");

-- AddForeignKey
ALTER TABLE "Review" ADD CONSTRAINT "Review_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Review" ADD CONSTRAINT "Review_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Review" ADD CONSTRAINT "Review_orderItemId_fkey" FOREIGN KEY ("orderItemId") REFERENCES "OrderItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewMedia" ADD CONSTRAINT "ReviewMedia_reviewId_fkey" FOREIGN KEY ("reviewId") REFERENCES "Review"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewMedia" ADD CONSTRAINT "ReviewMedia_mediaId_fkey" FOREIGN KEY ("mediaId") REFERENCES "MediaAsset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

