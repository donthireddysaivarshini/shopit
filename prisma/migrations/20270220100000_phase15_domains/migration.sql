-- AlterTable
ALTER TABLE "Domain" ADD COLUMN     "brokenSince" TIMESTAMP(3),
ADD COLUMN     "tlsExpiresAt" TIMESTAMP(3);

-- A name typed in by somebody who does not own it no longer blocks the owner.
DROP INDEX "Domain_hostname_key";
CREATE UNIQUE INDEX "Domain_storeId_hostname_key" ON "Domain"("storeId", "hostname");
CREATE INDEX "Domain_hostname_status_idx" ON "Domain"("hostname", "status");
CREATE UNIQUE INDEX "Domain_verified_hostname_key" ON "Domain"("hostname") WHERE status = 'VERIFIED';

-- Old stores that kept their domain only in the store itself.
INSERT INTO "Domain" (id, "storeId", hostname, type, "isPrimary", status, "verificationToken", "sslStatus", "updatedAt")
SELECT gen_random_uuid()::text, s.id, lower(s."customDomain"), 'CUSTOM', false, 'PENDING', COALESCE(s."domainVerificationToken", 'shopit-verify-' || replace(gen_random_uuid()::text, '-', '')), 'PENDING', now()
FROM "Store" s WHERE s."customDomain" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "Domain" d WHERE d.hostname = lower(s."customDomain"));
