-- CreateEnum
CREATE TYPE "ProductCardStyle" AS ENUM ('MINIMAL', 'IMAGE_FOCUSED', 'QUICK_ADD', 'DETAILED');

-- AlterTable
ALTER TABLE "Store" ADD COLUMN     "productCardStyle" "ProductCardStyle" NOT NULL DEFAULT 'MINIMAL';
