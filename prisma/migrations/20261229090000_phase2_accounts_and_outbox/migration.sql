-- AlterEnum
ALTER TYPE "OtpPurpose" ADD VALUE 'EMAIL_CHANGE';

-- AlterTable
ALTER TABLE "NotificationLog" ADD COLUMN     "audience" TEXT NOT NULL DEFAULT 'CUSTOMER',
ADD COLUMN     "dedupeKey" TEXT,
ADD COLUMN     "nextAttemptAt" TIMESTAMP(3),
ADD COLUMN     "notAfter" TIMESTAMP(3),
ADD COLUMN     "payload" JSONB,
ADD COLUMN     "providerMessageId" TEXT,
ADD COLUMN     "secretEnc" TEXT,
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ALTER COLUMN "storeId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "Store" ADD COLUMN     "deletionRequestedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "pendingEmail" TEXT,
ADD COLUMN     "termsAcceptedAt" TIMESTAMP(3),
ADD COLUMN     "termsVersion" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "NotificationLog_dedupeKey_key" ON "NotificationLog"("dedupeKey");

-- CreateIndex
CREATE INDEX "NotificationLog_status_nextAttemptAt_idx" ON "NotificationLog"("status", "nextAttemptAt");

