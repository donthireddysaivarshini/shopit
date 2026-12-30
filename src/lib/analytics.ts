import { prisma } from "@/lib/db";
import { escapeCsvCell } from "@/lib/orders";

const PAID_STATUSES = ["PAID", "CONFIRMED", "READY_TO_SHIP", "SHIPPED", "DELIVERED", "RETURN_REQUESTED"] as const;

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

export async function getStoreKpiSummary(storeId: string, days = 30) {
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const [agg, byPayment, funnel] = await Promise.all([
    prisma.order.aggregate({
      where: { storeId, status: { in: [...PAID_STATUSES] }, createdAt: { gte: cutoff } },
      _sum: { totalInPaise: true },
      _count: { _all: true },
    }),
    prisma.order.groupBy({
      by: ["paymentMethod"],
      where: { storeId, status: { notIn: ["CANCELLED", "FAILED"] }, createdAt: { gte: cutoff } },
      _count: { _all: true },
      _sum: { totalInPaise: true },
    }),
    prisma.analyticsEvent.groupBy({
      by: ["eventType"],
      where: { storeId, createdAt: { gte: cutoff } },
      _count: { _all: true },
    }),
  ]);

  const totalRevenueInPaise = agg._sum.totalInPaise ?? 0;
  const paidOrderCount = agg._count._all;
  const aovInPaise = paidOrderCount > 0 ? Math.round(totalRevenueInPaise / paidOrderCount) : 0;

  return {
    totalRevenueInPaise,
    paidOrderCount,
    aovInPaise,
    paymentSplit: byPayment.map((p) => ({
      method: p.paymentMethod,
      count: p._count._all,
      totalInPaise: p._sum.totalInPaise ?? 0,
    })),
    funnelCounts: Object.fromEntries(funnel.map((f) => [f.eventType, f._count._all])),
  };
}

export async function getStoreCustomersCrm(storeId: string, q?: string) {
  const customers = await prisma.customer.findMany({
    where: {
      storeId,
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: "insensitive" } },
              { phone: { contains: q, mode: "insensitive" } },
              { email: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    include: {
      orders: {
        where: { status: { notIn: ["CANCELLED", "FAILED"] } },
        select: { totalInPaise: true, createdAt: true },
        orderBy: { createdAt: "desc" },
      },
    },
    orderBy: { updatedAt: "desc" },
    take: 200,
  });

  return customers.map((c) => ({
    id: c.id,
    name: c.name || "Guest Shopper",
    phone: c.phone,
    email: c.email || "",
    orderCount: c.orders.length,
    totalSpendInPaise: c.orders.reduce((sum, o) => sum + o.totalInPaise, 0),
    lastOrderAt: c.orders[0]?.createdAt ?? null,
  }));
}

export function serializeCustomersCsv(
  rows: Array<{ name: string; phone: string | null; email: string; orderCount: number; totalSpendInPaise: number; lastOrderAt: Date | null }>
): string {
  const headers = ["Name", "Phone", "Email", "Orders", "Total Spend (INR)", "Last Order Date"];
  const lines = [headers.map(escapeCsvCell).join(",")];
  for (const r of rows) {
    lines.push(
      [
        r.name,
        r.phone,
        r.email,
        String(r.orderCount),
        (r.totalSpendInPaise / 100).toFixed(2),
        r.lastOrderAt ? r.lastOrderAt.toISOString().slice(0, 10) : "",
      ]
        .map(escapeCsvCell)
        .join(",")
    );
  }
  return lines.join("\n");
}
