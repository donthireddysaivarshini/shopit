import { prisma } from "@/lib/db";

export async function getRelatedProducts(storeId: string, excludeProductId: string, take = 4) {
  return prisma.product.findMany({
    where: { storeId, isActive: true, id: { not: excludeProductId } },
    orderBy: { createdAt: "desc" },
    take,
  });
}
