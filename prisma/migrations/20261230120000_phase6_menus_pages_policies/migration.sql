-- M19 and M20: typed links in menus, system menus, page and policy fields.
ALTER TABLE "Menu" RENAME COLUMN "title" TO "name";
ALTER TABLE "Menu" ADD COLUMN "isSystem" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "MenuItem" RENAME COLUMN "linkType" TO "linkKind";
ALTER TABLE "MenuItem" RENAME COLUMN "targetId" TO "linkRefId";
ALTER TABLE "MenuItem" ADD COLUMN "openInNewTab" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "MenuItem" ALTER COLUMN "linkKind" SET DEFAULT 'URL';
ALTER TABLE "MenuItem" ALTER COLUMN "url" DROP NOT NULL;

INSERT INTO "Menu" ("id", "storeId", "handle", "name", "isSystem", "updatedAt")
SELECT 'menu_' || md5(s."id" || m.handle), s."id", m.handle, m.name, true, NOW()
FROM "Store" s CROSS JOIN (VALUES ('main-menu', 'Main menu'), ('footer-menu', 'Footer menu')) AS m(handle, name)
ON CONFLICT ("storeId", "handle") DO UPDATE SET "isSystem" = true;

UPDATE "MenuItem" i SET "menuId" = m."id"
FROM "Menu" m
WHERE i."menuId" IS NULL AND m."storeId" = i."storeId" AND m."handle" = CASE WHEN i."location" = 'FOOTER' THEN 'footer-menu' ELSE 'main-menu' END;

-- Addresses inside the store become links to the thing itself, so they follow a changed address.
UPDATE "MenuItem" SET "url" = regexp_replace("url", '^/storefront/[^/]+', '') WHERE "url" LIKE '/storefront/%';
UPDATE "MenuItem" SET "url" = '/' WHERE "url" = '';
UPDATE "MenuItem" i SET "linkKind" = 'PAGE', "linkRefId" = t."id", "url" = NULL FROM "Page" t WHERE t."storeId" = i."storeId" AND i."url" = '/pages/' || t."slug";
UPDATE "MenuItem" i SET "linkKind" = 'POLICY', "linkRefId" = t."id", "url" = NULL FROM "PolicyPage" t WHERE t."storeId" = i."storeId" AND i."url" = '/policies/' || t."slug";
UPDATE "MenuItem" i SET "linkKind" = 'PRODUCT', "linkRefId" = t."id", "url" = NULL FROM "Product" t WHERE t."storeId" = i."storeId" AND i."url" = '/products/' || t."slug";
UPDATE "MenuItem" i SET "linkKind" = 'CATEGORY', "linkRefId" = t."id", "url" = NULL FROM "Category" t WHERE t."storeId" = i."storeId" AND i."url" = '/category/' || t."slug";
UPDATE "MenuItem" i SET "linkKind" = 'COLLECTION', "linkRefId" = t."id", "url" = NULL FROM "Collection" t WHERE t."storeId" = i."storeId" AND i."url" = '/collections/' || t."slug";
UPDATE "MenuItem" SET "linkKind" = 'HOME', "url" = NULL WHERE "url" = '/';
UPDATE "MenuItem" SET "linkKind" = 'ALL_PRODUCTS', "url" = NULL WHERE "url" = '/products';
UPDATE "MenuItem" SET "linkKind" = 'CONTACT', "url" = NULL WHERE "url" = '/contact';
UPDATE "MenuItem" SET "linkKind" = 'SEARCH', "url" = NULL WHERE "url" = '/search';
UPDATE "MenuItem" SET "linkKind" = 'URL' WHERE "url" IS NOT NULL;

ALTER TABLE "MenuItem" ALTER COLUMN "menuId" SET NOT NULL;
CREATE INDEX "MenuItem_menuId_parentId_sortOrder_idx" ON "MenuItem"("menuId", "parentId", "sortOrder");

ALTER TABLE "Page" ADD COLUMN "isSystem" BOOLEAN NOT NULL DEFAULT false, ADD COLUMN "publishedAt" TIMESTAMP(3);
UPDATE "Page" SET "status" = CASE WHEN "isPublished" THEN 'PUBLISHED' ELSE 'DRAFT' END, "publishedAt" = CASE WHEN "isPublished" THEN "createdAt" END;

ALTER TABLE "PolicyPage" ADD COLUMN "policyType" TEXT, ADD COLUMN "seoTitle" TEXT, ADD COLUMN "seoDescription" TEXT, ADD COLUMN "isCustomised" BOOLEAN NOT NULL DEFAULT false;
UPDATE "PolicyPage" SET "policyType" = CASE "slug"
  WHEN 'shipping-policy' THEN 'SHIPPING' WHEN 'refund-policy' THEN 'RETURNS_REFUNDS' WHEN 'return-policy' THEN 'RETURNS_REFUNDS'
  WHEN 'privacy-policy' THEN 'PRIVACY' WHEN 'terms-of-service' THEN 'TERMS' WHEN 'cancellation-policy' THEN 'CANCELLATION' END;
-- Nobody could edit a policy before; text that differs from what was generated is kept safe all the same.
UPDATE "PolicyPage" SET "isCustomised" = true WHERE "updatedAt" > "createdAt" + INTERVAL '1 minute';
