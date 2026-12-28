import { SELLABLE_PRODUCT_WHERE } from "@/lib/catalog/sellable";
import { prisma } from "@/lib/db";

export async function getRelatedProducts(storeId: string, excludeProductId: string, take = 4) {
  return prisma.product.findMany({
    where: { storeId, ...SELLABLE_PRODUCT_WHERE, id: { not: excludeProductId } },
    orderBy: { createdAt: "desc" },
    take,
  });
}
