import { prisma } from "@/lib/db";

const PAID_STATUSES = ["PAID", "FULFILLED"] as const;

export async function getRevenueSeries(storeId: string, days = 30): Promise<{ date: string; revenueInPaise: number }[]> {
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const orders = await prisma.order.findMany({
    where: { storeId, status: { in: [...PAID_STATUSES] }, createdAt: { gte: cutoff } },
    select: { createdAt: true, totalInPaise: true },
  });

  const buckets = new Map<string, number>();
  for (let i = days - 1; i >= 0; i--) {
    const date = new Date(Date.now() - i * 24 * 60 * 60 * 1000);
    buckets.set(date.toISOString().slice(0, 10), 0);
  }
  for (const order of orders) {
    const key = order.createdAt.toISOString().slice(0, 10);
    buckets.set(key, (buckets.get(key) ?? 0) + order.totalInPaise);
  }

  return Array.from(buckets.entries()).map(([date, revenueInPaise]) => ({ date, revenueInPaise }));
}

export async function getTopProducts(storeId: string, take = 5) {
  const grouped = await prisma.orderItem.groupBy({
    by: ["productId"],
    _sum: { quantity: true },
    where: { productId: { not: null }, order: { storeId, status: { in: [...PAID_STATUSES] } } },
    orderBy: { _sum: { quantity: "desc" } },
    take,
  });

  if (grouped.length === 0) return [];

  const productIds = grouped.map((g) => g.productId).filter((id): id is string => id !== null);
  const products = await prisma.product.findMany({ where: { id: { in: productIds } } });
  return grouped
    .map((g) => {
      const product = products.find((p) => p.id === g.productId);
      if (!product) return null;
      return { product, unitsSold: g._sum.quantity ?? 0 };
    })
    .filter((row): row is { product: (typeof products)[number]; unitsSold: number } => row !== null);
}

export async function getLowStockProducts(storeId: string, threshold = 5) {
  const products = await prisma.product.findMany({
    where: { storeId, isActive: true, deletedAt: null },
    include: { variants: true },
  });

  return products.filter((product) => {
    if (product.variants.length > 0) {
      return product.variants.every((v) => v.inventory <= threshold);
    }
    return product.inventory <= threshold;
  });
}
