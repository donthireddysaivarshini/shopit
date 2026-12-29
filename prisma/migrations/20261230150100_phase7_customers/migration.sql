-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "acceptsMarketing" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "emailNormalized" TEXT,
ADD COLUMN     "emailVerifiedAt" TIMESTAMP(3),
ADD COLUMN     "failedLoginAttempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "firstName" TEXT,
ADD COLUMN     "hasAccount" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "lastLoginAt" TIMESTAMP(3),
ADD COLUMN     "lastName" TEXT,
ADD COLUMN     "lockedUntil" TIMESTAMP(3),
ADD COLUMN     "marketingConsentAt" TIMESTAMP(3),
ADD COLUMN     "notes" TEXT,
ADD COLUMN     "passwordHash" TEXT,
ADD COLUMN     "sessionVersion" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "status" TEXT NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN     "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
ALTER COLUMN "phone" DROP NOT NULL;

-- AlterTable
ALTER TABLE "CustomerAddress" ADD COLUMN     "addressLine2" TEXT,
ADD COLUMN     "country" TEXT NOT NULL DEFAULT 'IN',
ADD COLUMN     "landmark" TEXT,
ADD COLUMN     "stateCode" TEXT;

-- CreateTable
CREATE TABLE "CustomerIdentity" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "providerSubject" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CustomerIdentity_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CustomerIdentity_storeId_provider_providerSubject_key" ON "CustomerIdentity"("storeId", "provider", "providerSubject");

-- CreateIndex
CREATE UNIQUE INDEX "Customer_storeId_emailNormalized_key" ON "Customer"("storeId", "emailNormalized");

-- AddForeignKey
ALTER TABLE "CustomerIdentity" ADD CONSTRAINT "CustomerIdentity_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- An email becomes the identity only where one customer of the store has it. Nobody gets an account
-- by this: an account opens only after its email was confirmed (AUTHENTICATION §4.7).
UPDATE "Customer" c SET "emailNormalized" = lower(btrim(c."email"))
WHERE btrim(COALESCE(c."email", '')) <> '' AND c."phoneVerifiedAt" IS NULL -- who signed in by phone typed the email without proof
  AND NOT EXISTS (SELECT 1 FROM "Customer" o WHERE o."storeId" = c."storeId" AND o."id" <> c."id" AND lower(btrim(o."email")) = lower(btrim(c."email")));
UPDATE "Customer" SET "firstName" = split_part(btrim("name"), ' ', 1), "lastName" = NULLIF(btrim(substr(btrim("name"), length(split_part(btrim("name"), ' ', 1)) + 1)), '') WHERE btrim(COALESCE("name", '')) <> '';
