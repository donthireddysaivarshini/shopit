-- Phase 4/6 additive migrations: M19 (Menus & hierarchy) and M20 (ThemeVersion & Page SEO/status).
CREATE TABLE IF NOT EXISTS "Menu" (
  "id" TEXT NOT NULL,
  "storeId" TEXT NOT NULL,
  "handle" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Menu_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "Menu_storeId_handle_key" ON "Menu"("storeId", "handle");

ALTER TABLE "MenuItem" ADD COLUMN IF NOT EXISTS "menuId" TEXT;
ALTER TABLE "MenuItem" ADD COLUMN IF NOT EXISTS "parentId" TEXT;
ALTER TABLE "MenuItem" ADD COLUMN IF NOT EXISTS "linkType" TEXT NOT NULL DEFAULT 'CUSTOM';
ALTER TABLE "MenuItem" ADD COLUMN IF NOT EXISTS "targetId" TEXT;

CREATE TABLE IF NOT EXISTS "ThemeVersion" (
  "id" TEXT NOT NULL,
  "storeId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "themeJson" JSONB NOT NULL,
  "publishedByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ThemeVersion_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ThemeVersion_storeId_version_key" ON "ThemeVersion"("storeId", "version");
CREATE INDEX IF NOT EXISTS "ThemeVersion_storeId_createdAt_idx" ON "ThemeVersion"("storeId", "createdAt" DESC);

ALTER TABLE "Page" ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'PUBLISHED';
ALTER TABLE "Page" ADD COLUMN IF NOT EXISTS "seoTitle" TEXT;
ALTER TABLE "Page" ADD COLUMN IF NOT EXISTS "seoDescription" TEXT;
