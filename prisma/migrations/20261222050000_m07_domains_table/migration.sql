-- M07: Dedicated Domain table for apex + www domains, DNS diagnostics, SSL state & Caddy on-demand TLS

-- AlterTable
ALTER TABLE "Page" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "ThemeSection" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- CreateTable
CREATE TABLE "Domain" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "hostname" TEXT NOT NULL,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "status" "DomainStatus" NOT NULL DEFAULT 'PENDING',
    "verificationToken" TEXT NOT NULL,
    "registrarHint" TEXT,
    "dnsDetails" JSONB,
    "sslStatus" TEXT NOT NULL DEFAULT 'PENDING',
    "lastCheckedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Domain_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Domain_hostname_key" ON "Domain"("hostname");

-- CreateIndex
CREATE INDEX "Domain_storeId_isPrimary_idx" ON "Domain"("storeId", "isPrimary");

-- AddForeignKey
ALTER TABLE "Domain" ADD CONSTRAINT "Domain_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Safe Backfill from existing Store.customDomain rows
INSERT INTO "Domain" ("id", "storeId", "hostname", "isPrimary", "status", "verificationToken", "sslStatus", "createdAt", "updatedAt")
SELECT
  'dom_' || s."id",
  s."id",
  lower(s."customDomain"),
  true,
  CASE WHEN s."domainStatus" = 'NONE' THEN 'PENDING'::"DomainStatus" ELSE s."domainStatus" END,
  COALESCE(s."domainVerificationToken", 'shopit-verify-' || s."id"),
  CASE WHEN s."domainStatus" = 'VERIFIED' THEN 'ACTIVE' ELSE 'PENDING' END,
  NOW(),
  NOW()
FROM "Store" s
WHERE s."customDomain" IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM "Domain" d WHERE d."hostname" = lower(s."customDomain"));
