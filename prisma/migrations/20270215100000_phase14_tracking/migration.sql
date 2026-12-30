-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "attribution" JSONB;

-- Ids that could be saved before but were never used move to the place the shop reads.
INSERT INTO "MerchantIntegration" (id, "storeId", provider, category, "isEnabled", "isTestMode", "publicConfig", "updatedAt")
SELECT gen_random_uuid()::text, "storeId", 'GA4', 'ANALYTICS', false, false, jsonb_build_object('id', "ga4MeasurementId"), now() FROM "StoreProfile" WHERE "ga4MeasurementId" ~ '^G-[A-Z0-9]{4,18}$'
UNION ALL
SELECT gen_random_uuid()::text, "storeId", 'META_PIXEL', 'ANALYTICS', false, false, jsonb_build_object('id', "metaPixelId"), now() FROM "StoreProfile" WHERE "metaPixelId" ~ '^[0-9]{10,20}$'
ON CONFLICT ("storeId", provider) DO NOTHING;
