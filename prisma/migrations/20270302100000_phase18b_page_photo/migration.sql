-- A photo for pages the merchant writes, such as "About us". Only additions.
ALTER TABLE "Page" ADD COLUMN "imageMediaId" TEXT,
ADD COLUMN "imagePlace" TEXT NOT NULL DEFAULT 'TOP';
