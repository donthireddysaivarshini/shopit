-- Phase 3 additive migrations: M18 (MediaAsset, ProductMedia) and M22 (StockMovement ledger).
CREATE TABLE IF NOT EXISTS "MediaAsset" (
  "id" TEXT NOT NULL,
  "storeId" TEXT NOT NULL,
  "url" TEXT NOT NULL,
  "altText" TEXT,
  "mimeType" TEXT,
  "sizeBytes" INTEGER,
  "width" INTEGER,
  "height" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MediaAsset_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "MediaAsset_storeId_createdAt_idx" ON "MediaAsset"("storeId", "createdAt" DESC);

CREATE TABLE IF NOT EXISTS "ProductMedia" (
  "id" TEXT NOT NULL,
  "storeId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "assetId" TEXT NOT NULL,
  "optionValue" TEXT,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProductMedia_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ProductMedia_productId_assetId_key" ON "ProductMedia"("productId", "assetId");
CREATE INDEX IF NOT EXISTS "ProductMedia_storeId_productId_sortOrder_idx" ON "ProductMedia"("storeId", "productId", "sortOrder");

CREATE TABLE IF NOT EXISTS "StockMovement" (
  "id" TEXT NOT NULL,
  "storeId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "variantId" TEXT,
  "previousQty" INTEGER NOT NULL,
  "nextQty" INTEGER NOT NULL,
  "delta" INTEGER NOT NULL,
  "reason" TEXT NOT NULL,
  "actorUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StockMovement_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "StockMovement_storeId_productId_createdAt_idx" ON "StockMovement"("storeId", "productId", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "StockMovement_storeId_variantId_createdAt_idx" ON "StockMovement"("storeId", "variantId", "createdAt" DESC);
