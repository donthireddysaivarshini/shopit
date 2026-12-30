-- AlterTable
ALTER TABLE "Store" ADD COLUMN     "publishedAt" TIMESTAMP(3),
ADD COLUMN     "seoDescription" TEXT,
ADD COLUMN     "seoTitle" TEXT;

-- AlterTable
ALTER TABLE "StoreProfile" ADD COLUMN     "grievanceOfficerContact" TEXT,
ADD COLUMN     "grievanceOfficerName" TEXT,
ADD COLUMN     "supportHours" TEXT;

-- Stores that are live went live at some time.
UPDATE "Store" s SET "publishedAt" = COALESCE((SELECT p."onboardingCompletedAt" FROM "StoreProfile" p WHERE p."storeId" = s.id), s."createdAt") WHERE s.status = 'ACTIVE';

-- The GST number, legal name and state were kept in two places. Invoices read the tax settings first,
-- so those win; gaps are filled from the other place. From now on both are always written together.
INSERT INTO "TaxSettings" (id, "storeId", gstin, "legalName", "stateCode", "stateName", "updatedAt")
SELECT gen_random_uuid()::text, p."storeId", p.gstin, p."businessLegalName", p."stateCode", p."stateName", now() FROM "StoreProfile" p
WHERE (p.gstin IS NOT NULL OR p."businessLegalName" IS NOT NULL OR p."stateCode" IS NOT NULL) AND NOT EXISTS (SELECT 1 FROM "TaxSettings" t WHERE t."storeId" = p."storeId");
UPDATE "TaxSettings" t SET
  "stateCode" = CASE WHEN t.gstin IS NULL AND p.gstin IS NOT NULL THEN p."stateCode" ELSE COALESCE(t."stateCode", p."stateCode") END,
  "stateName" = CASE WHEN t.gstin IS NULL AND p.gstin IS NOT NULL THEN p."stateName" ELSE COALESCE(t."stateName", p."stateName") END,
  gstin = COALESCE(t.gstin, p.gstin), "legalName" = COALESCE(t."legalName", p."businessLegalName")
FROM "StoreProfile" p WHERE p."storeId" = t."storeId";
UPDATE "StoreProfile" p SET gstin = t.gstin, "businessLegalName" = t."legalName", "stateCode" = t."stateCode", "stateName" = t."stateName" FROM "TaxSettings" t WHERE t."storeId" = p."storeId";
