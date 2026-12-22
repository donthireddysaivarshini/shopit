-- M06: Storefront Content Blocks (ThemeSection), Menus, CMS Pages, Contact Inbox, Maintenance Mode & Review Moderation

-- AlterTable
ALTER TABLE "Collection" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "Review" ADD COLUMN     "isApproved" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "isVerifiedBuyer" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "SizeChart" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "Store" ADD COLUMN     "announcementEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "announcementLink" TEXT,
ADD COLUMN     "announcementText" TEXT,
ADD COLUMN     "draftTemplateId" TEXT,
ADD COLUMN     "draftTheme" JSONB,
ADD COLUMN     "maintenanceMessage" TEXT,
ADD COLUMN     "maintenanceMode" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "ThemeSection" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT,
    "config" JSONB NOT NULL DEFAULT '{}',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ThemeSection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MenuItem" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "location" TEXT NOT NULL DEFAULT 'HEADER',
    "label" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MenuItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Page" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "contentMd" TEXT NOT NULL,
    "isPublished" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Page_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContactSubmission" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "message" TEXT NOT NULL,
    "isRead" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContactSubmission_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ThemeSection_storeId_sortOrder_idx" ON "ThemeSection"("storeId", "sortOrder");

-- CreateIndex
CREATE INDEX "MenuItem_storeId_location_sortOrder_idx" ON "MenuItem"("storeId", "location", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "Page_storeId_slug_key" ON "Page"("storeId", "slug");

-- CreateIndex
CREATE INDEX "ContactSubmission_storeId_createdAt_idx" ON "ContactSubmission"("storeId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "Review_productId_isApproved_createdAt_idx" ON "Review"("productId", "isApproved", "createdAt" DESC);

-- AddForeignKey
ALTER TABLE "ThemeSection" ADD CONSTRAINT "ThemeSection_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MenuItem" ADD CONSTRAINT "MenuItem_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Page" ADD CONSTRAINT "Page_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContactSubmission" ADD CONSTRAINT "ContactSubmission_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Safe Backfill: default ThemeSection rows for existing stores
INSERT INTO "ThemeSection" ("id", "storeId", "type", "title", "sortOrder", "isEnabled", "createdAt", "updatedAt")
SELECT 'sec_hero_' || s."id", s."id", 'HERO', 'Hero Banner', 0, true, NOW(), NOW()
FROM "Store" s
WHERE NOT EXISTS (SELECT 1 FROM "ThemeSection" ts WHERE ts."storeId" = s."id");

INSERT INTO "ThemeSection" ("id", "storeId", "type", "title", "sortOrder", "isEnabled", "createdAt", "updatedAt")
SELECT 'sec_prod_' || s."id", s."id", 'FEATURED_PRODUCTS', 'Featured Products', 1, true, NOW(), NOW()
FROM "Store" s
WHERE NOT EXISTS (SELECT 1 FROM "ThemeSection" ts WHERE ts."storeId" = s."id" AND ts."type" = 'FEATURED_PRODUCTS');
