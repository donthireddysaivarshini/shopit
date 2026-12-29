-- ADR-016: stock ledger as specified in DATABASE_SCHEMA_AND_ERD §5.5.
-- "StockMovement" was created by m18_m22, but no code has ever written to it.
CREATE TYPE "StockMovementReason" AS ENUM ('INITIAL', 'MANUAL_ADJUSTMENT', 'IMPORT', 'ORDER_COMMITTED', 'ORDER_CANCELLED', 'RETURN_RESTOCKED', 'RTO_RESTOCKED', 'DAMAGE', 'CORRECTION');

DROP INDEX "StockMovement_storeId_productId_createdAt_idx";
DROP INDEX "StockMovement_storeId_variantId_createdAt_idx";

ALTER TABLE "StockMovement" RENAME COLUMN "nextQty" TO "balanceAfter";
ALTER TABLE "StockMovement"
  DROP COLUMN "previousQty",
  ADD COLUMN "referenceType" TEXT,
  ADD COLUMN "referenceId" TEXT,
  ADD COLUMN "note" TEXT,
  ALTER COLUMN "reason" TYPE "StockMovementReason" USING ("reason"::"StockMovementReason");

CREATE INDEX "StockMovement_storeId_productId_variantId_createdAt_idx" ON "StockMovement"("storeId", "productId", "variantId", "createdAt" DESC);
CREATE INDEX "StockMovement_referenceType_referenceId_idx" ON "StockMovement"("referenceType", "referenceId");

-- Opening entry for everything that already has stock, so stock equals its history from now on.
INSERT INTO "StockMovement" ("id", "storeId", "productId", "variantId", "delta", "balanceAfter", "reason", "createdAt")
SELECT 'init_' || p."id", p."storeId", p."id", NULL, p."inventory", p."inventory", 'INITIAL', NOW()
FROM "Product" p WHERE p."inventory" <> 0
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "StockMovement" ("id", "storeId", "productId", "variantId", "delta", "balanceAfter", "reason", "createdAt")
SELECT 'init_' || v."id", p."storeId", p."id", v."id", v."inventory", v."inventory", 'INITIAL', NOW()
FROM "ProductVariant" v JOIN "Product" p ON p."id" = v."productId" WHERE v."inventory" <> 0
ON CONFLICT ("id") DO NOTHING;
