-- ADR-014, 015, 017 (steps M18 and M21). "MediaAsset" and "ProductMedia" were created by
-- m18_m22 and never written to; their columns are renamed to the names of the schema document.
-- DropForeignKey
ALTER TABLE "ProductMedia" DROP CONSTRAINT "ProductMedia_assetId_fkey";

-- DropIndex
DROP INDEX "MediaAsset_storeId_createdAt_idx";

-- DropIndex
DROP INDEX "ProductMedia_productId_assetId_key";

-- DropIndex
DROP INDEX "ProductMedia_storeId_productId_sortOrder_idx";

-- AlterTable
ALTER TABLE "Category" ADD COLUMN     "description" TEXT,
ADD COLUMN     "imageMediaId" TEXT,
ADD COLUMN     "isVisible" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "seoDescription" TEXT,
ADD COLUMN     "seoTitle" TEXT,
ADD COLUMN     "sortOrder" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "Collection" ADD COLUMN     "imageMediaId" TEXT,
ADD COLUMN     "isSystem" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "seoDescription" TEXT,
ADD COLUMN     "seoTitle" TEXT,
ADD COLUMN     "sortMode" TEXT NOT NULL DEFAULT 'MANUAL';

-- AlterTable
UPDATE "MediaAsset" SET "altText" = COALESCE("altText", ''), "sizeBytes" = COALESCE("sizeBytes", 0), "mimeType" = COALESCE("mimeType", 'image/webp');
ALTER TABLE "MediaAsset" RENAME COLUMN "altText" TO "alt";
ALTER TABLE "MediaAsset" RENAME COLUMN "sizeBytes" TO "bytes";
ALTER TABLE "MediaAsset" ALTER COLUMN "alt" SET NOT NULL,
ALTER COLUMN "alt" SET DEFAULT '',
ALTER COLUMN "bytes" SET NOT NULL,
ALTER COLUMN "bytes" SET DEFAULT 0,
ALTER COLUMN "mimeType" SET NOT NULL,
ALTER COLUMN "mimeType" SET DEFAULT 'image/webp',
ADD COLUMN     "blurDataUrl" TEXT,
ADD COLUMN     "folder" TEXT NOT NULL DEFAULT 'general',
ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'IMAGE',
ADD COLUMN     "storageKey" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "uploadedByUserId" TEXT;

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "brand" TEXT,
ADD COLUMN     "countryOfOrigin" TEXT,
ADD COLUMN     "productType" TEXT,
ADD COLUMN     "publishedAt" TIMESTAMP(3),
ADD COLUMN     "salesCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "shippingReturnsNote" TEXT,
ADD COLUMN     "shortDescription" TEXT,
ADD COLUMN     "tags" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "ProductCollection" ADD COLUMN     "pinned" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "ProductMedia" RENAME COLUMN "assetId" TO "mediaId";
ALTER TABLE "ProductMedia" RENAME COLUMN "sortOrder" TO "position";
ALTER TABLE "ProductMedia" DROP COLUMN "optionValue",
ADD COLUMN     "altOverride" TEXT,
ADD COLUMN     "optionValueId" TEXT;

-- AlterTable
ALTER TABLE "ProductOptionValue" ADD COLUMN     "swatchHex" TEXT;

-- AlterTable
ALTER TABLE "ProductVariant" ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "weightGrams" INTEGER;

-- AlterTable
ALTER TABLE "SizeChart" ADD COLUMN     "imageMediaId" TEXT,
ADD COLUMN     "notes" TEXT;

-- CreateTable
CREATE TABLE "StoreOptionPreset" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "values" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StoreOptionPreset_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StoreOptionPreset_storeId_name_key" ON "StoreOptionPreset"("storeId", "name");

-- CreateIndex
CREATE INDEX "MediaAsset_storeId_folder_createdAt_idx" ON "MediaAsset"("storeId", "folder", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "ProductMedia_productId_position_idx" ON "ProductMedia"("productId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "ProductMedia_productId_mediaId_key" ON "ProductMedia"("productId", "mediaId");

-- AddForeignKey
ALTER TABLE "ProductMedia" ADD CONSTRAINT "ProductMedia_mediaId_fkey" FOREIGN KEY ("mediaId") REFERENCES "MediaAsset"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductMedia" ADD CONSTRAINT "ProductMedia_optionValueId_fkey" FOREIGN KEY ("optionValueId") REFERENCES "ProductOptionValue"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StoreOptionPreset" ADD CONSTRAINT "StoreOptionPreset_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Existing product photos become media records. Addresses stay as they are.
INSERT INTO "MediaAsset" ("id", "storeId", "url", "alt", "folder", "createdAt")
SELECT 'img_' || md5(p."storeId" || '|' || img.url), p."storeId", img.url, COALESCE(MAX(p."imageAlts" ->> img.url), ''), 'products', NOW()
FROM "Product" p CROSS JOIN LATERAL unnest(p."images") AS img(url)
WHERE img.url <> ''
GROUP BY p."storeId", img.url
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "ProductMedia" ("id", "storeId", "productId", "mediaId", "position")
SELECT 'pm_' || md5(p."id" || '|' || img.url), p."storeId", p."id", 'img_' || md5(p."storeId" || '|' || img.url), MIN(img.ord)::int - 1
FROM "Product" p CROSS JOIN LATERAL unnest(p."images") WITH ORDINALITY AS img(url, ord)
WHERE img.url <> ''
GROUP BY p."id", p."storeId", img.url
ON CONFLICT DO NOTHING;

UPDATE "Product" SET "publishedAt" = "createdAt" WHERE "status" = 'ACTIVE' AND "publishedAt" IS NULL;

-- A deleted product gives its address back, so a new product can use it.
UPDATE "Product" SET "slug" = "slug" || '-deleted-' || right("id", 8) WHERE "deletedAt" IS NOT NULL;
