-- Phase 1 additive migration: add Domain.type ("SUBDOMAIN" | "CUSTOM")
-- and idempotently backfill one SUBDOMAIN row per existing Store.
ALTER TABLE "Domain"
ADD COLUMN IF NOT EXISTS "type" TEXT NOT NULL DEFAULT 'CUSTOM';

-- Mark any store-subdomain hosts that don't yet exist in "Domain".
-- Uses a deterministic id derived from Store.id so re-runs stay idempotent.
INSERT INTO "Domain" (
  "id",
  "storeId",
  "hostname",
  "type",
  "isPrimary",
  "status",
  "verificationToken",
  "sslStatus",
  "createdAt",
  "updatedAt"
)
SELECT
  'sub_' || s."id",
  s."id",
  lower(s."subdomain") || '.shopit.app',
  'SUBDOMAIN',
  NOT EXISTS (
    SELECT 1 FROM "Domain" d2
    WHERE d2."storeId" = s."id" AND d2."isPrimary" = true
  ),
  'VERIFIED'::"DomainStatus",
  'platform-managed',
  'ACTIVE',
  NOW(),
  NOW()
FROM "Store" s
WHERE NOT EXISTS (
  SELECT 1 FROM "Domain" d
  WHERE d."storeId" = s."id" AND d."type" = 'SUBDOMAIN'
)
ON CONFLICT ("hostname") DO NOTHING;
