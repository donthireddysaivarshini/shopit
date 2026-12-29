-- CreateEnum
CREATE TYPE "TemplateKind" AS ENUM ('SECTIONED', 'LEGACY');

-- CreateEnum
CREATE TYPE "ThemeRole" AS ENUM ('DRAFT', 'PUBLISHED');

-- DropIndex
DROP INDEX "ThemeVersion_storeId_createdAt_idx";

-- DropIndex
DROP INDEX "ThemeVersion_storeId_version_key";

-- AlterTable
ALTER TABLE "Store" ADD COLUMN     "previewSecret" TEXT;

-- AlterTable
ALTER TABLE "Template" ADD COLUMN     "isEnabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "kind" "TemplateKind" NOT NULL DEFAULT 'LEGACY',
ADD COLUMN     "schemaVersion" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "ThemeVersion" DROP COLUMN "publishedByUserId",
DROP COLUMN "themeJson",
DROP COLUMN "version",
ADD COLUMN     "createdByUserId" TEXT,
ADD COLUMN     "document" JSONB NOT NULL,
ADD COLUMN     "label" TEXT,
ADD COLUMN     "schemaVersion" INTEGER NOT NULL,
ADD COLUMN     "source" TEXT NOT NULL,
ADD COLUMN     "templateKey" TEXT NOT NULL;

-- CreateTable
CREATE TABLE "StoreTheme" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "templateKey" TEXT NOT NULL,
    "role" "ThemeRole" NOT NULL,
    "schemaVersion" INTEGER NOT NULL,
    "document" JSONB NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "updatedByUserId" TEXT,
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StoreTheme_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StoreTheme_storeId_templateKey_role_key" ON "StoreTheme"("storeId", "templateKey", "role");

-- CreateIndex
CREATE INDEX "ThemeVersion_storeId_templateKey_createdAt_idx" ON "ThemeVersion"("storeId", "templateKey", "createdAt" DESC);

-- AddForeignKey
ALTER TABLE "StoreTheme" ADD CONSTRAINT "StoreTheme_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- "ThemeVersion" was never written to. If it does hold rows, this migration stops instead of losing them.
UPDATE "Template" SET "kind" = 'SECTIONED' WHERE "key" = 'fashion';
