import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { eachDay, rangeOf, type Period } from "./period";

/** Orders whose money the merchant has or had: paid online, by hand, or cash that was collected. */
const RECEIVED = ["PAID", "PARTIALLY_REFUNDED", "REFUNDED", "COD_COLLECTED"];
const received = Prisma.sql`o."paymentStatus" IN (${Prisma.join(RECEIVED)})`;
const indiaDay = (column: Prisma.Sql) => Prisma.sql`to_char((${column} AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD')`;
const placed = (storeId: string, p: Period) => {
  const { gte, lt } = rangeOf(p);
  return Prisma.sql`o."storeId" = ${storeId} AND o."placedAt" >= ${gte} AND o."placedAt" < ${lt}`;
};

export type SalesDay = { day: string; orders: number; items: number; discounts: number; delivery: number; tax: number; total: number; refunds: number; net: number };
export type Sales = { days: SalesDay[]; sum: Omit<SalesDay, "day">; average: number };

/**
 * Sales of a period (AC-ANA-01). An order counts on the day it was placed, once its money has arrived.
 * A refund counts on the day it was paid out. Net is what came in minus what went back.
 */
export async function salesReport(storeId: string, p: Period): Promise<Sales> {
  const { gte, lt } = rangeOf(p);
  const [orders, refunds] = await Promise.all([
    prisma.$queryRaw<{ day: string; orders: number; items: number; discounts: number; delivery: number; tax: number; total: number }[]>`
      SELECT ${indiaDay(Prisma.sql`o."placedAt"`)} AS day, COUNT(*)::int AS orders, SUM(o."subtotalInPaise")::float8 AS items, SUM(o."discountInPaise")::float8 AS discounts,
        SUM(o."shippingInPaise" + o."codFeeInPaise")::float8 AS delivery, SUM(COALESCE(o."taxInPaise", 0))::float8 AS tax, SUM(o."totalInPaise")::float8 AS total
      FROM "Order" o WHERE ${placed(storeId, p)} AND ${received} GROUP BY 1`,
    prisma.$queryRaw<{ day: string; amount: number }[]>`
      SELECT ${indiaDay(Prisma.sql`r."processedAt"`)} AS day, SUM(r."amountInPaise")::float8 AS amount
      FROM "Refund" r WHERE r."storeId" = ${storeId} AND r.status = 'PROCESSED' AND r."processedAt" >= ${gte} AND r."processedAt" < ${lt} GROUP BY 1`,
  ]);
  const days = eachDay(p).map((day): SalesDay => {
    const o = orders.find((x) => x.day === day) ?? { orders: 0, items: 0, discounts: 0, delivery: 0, tax: 0, total: 0 };
    const back = refunds.find((x) => x.day === day)?.amount ?? 0;
    return { ...o, day, refunds: back, net: o.total - back };
  });
  const sum = days.reduce((s, d) => ({ orders: s.orders + d.orders, items: s.items + d.items, discounts: s.discounts + d.discounts, delivery: s.delivery + d.delivery, tax: s.tax + d.tax, total: s.total + d.total, refunds: s.refunds + d.refunds, net: s.net + d.net }),
    { orders: 0, items: 0, discounts: 0, delivery: 0, tax: 0, total: 0, refunds: 0, net: 0 });
  return { days, sum, average: sum.orders > 0 ? Math.round(sum.total / sum.orders) : 0 };
}

/** All orders placed in the period, paid or not. */
export async function orderCounts(storeId: string, p: Period) {
  const [row] = await prisma.$queryRaw<{ placed: number; prepaid: number; cod: number; cancelled: number; returnedToSeller: number; toCollect: number }[]>`
    SELECT COUNT(*) FILTER (WHERE o.status NOT IN ('PENDING_PAYMENT', 'FAILED'))::int AS placed,
      COUNT(*) FILTER (WHERE o."paymentMethod" <> 'COD' AND o.status NOT IN ('PENDING_PAYMENT', 'FAILED'))::int AS prepaid, COUNT(*) FILTER (WHERE o."paymentMethod" = 'COD' AND o.status <> 'FAILED')::int AS cod,
      COUNT(*) FILTER (WHERE o.status = 'CANCELLED')::int AS cancelled, COUNT(*) FILTER (WHERE o."fulfillmentStatus" = 'RTO')::int AS "returnedToSeller",
      COALESCE(SUM(o."totalInPaise") FILTER (WHERE o."paymentStatus" = 'COD_PENDING' AND o.status NOT IN ('CANCELLED', 'FAILED')), 0)::float8 AS "toCollect"
    FROM "Order" o WHERE ${placed(storeId, p)}`;
  return row;
}

/** Extras are part of the label of a line; a report counts the dish, not every mix of toppings. */
const variantOnly = Prisma.sql`CASE WHEN jsonb_array_length(i."modifiersSnapshot") = 0 THEN i."variantLabelSnapshot"
  ELSE (SELECT string_agg(v, ' / ') FROM jsonb_each_text(COALESCE(i."optionValuesSnapshot", '{}'::jsonb)) AS x(k, v)) END`;
export type ProductRow = { name: string; variant: string | null; units: number; revenue: number; views: number | null };
export async function productReport(storeId: string, p: Period, take: number): Promise<ProductRow[]> {
  const { gte, lt } = rangeOf(p);
  return prisma.$queryRaw<ProductRow[]>`
    SELECT i."productNameSnapshot" AS name, ${variantOnly} AS variant, SUM(i.quantity - i."returnedQuantity")::int AS units,
      SUM(i."priceInPaiseSnapshot" * i.quantity - i."discountInPaise")::float8 AS revenue,
      (SELECT COUNT(*)::int FROM "AnalyticsEvent" e WHERE e."storeId" = ${storeId} AND e."eventType" = 'PRODUCT_VIEW' AND e."productId" = i."productId" AND e."createdAt" >= ${gte} AND e."createdAt" < ${lt}) AS views
    FROM "OrderItem" i JOIN "Order" o ON o.id = i."orderId" WHERE ${placed(storeId, p)} AND ${received}
    GROUP BY 1, 2, i."productId" ORDER BY units DESC, revenue DESC, name, variant LIMIT ${take}`;
}

export type DiscountRow = { code: string; uses: number; given: number; revenue: number };
export async function discountReport(storeId: string, p: Period, take: number): Promise<DiscountRow[]> {
  return prisma.$queryRaw<DiscountRow[]>`
    SELECT o."discountCode" AS code, COUNT(*)::int AS uses, SUM(o."discountInPaise")::float8 AS given, SUM(o."totalInPaise")::float8 AS revenue
    FROM "Order" o WHERE ${placed(storeId, p)} AND ${received} AND o."discountCode" IS NOT NULL GROUP BY 1 ORDER BY uses DESC, code LIMIT ${take}`;
}

export type CityRow = { city: string; orders: number; revenue: number };
export async function cityReport(storeId: string, p: Period, take: number): Promise<CityRow[]> {
  return prisma.$queryRaw<CityRow[]>`
    SELECT INITCAP(TRIM(o."shippingAddress"->>'city')) AS city, COUNT(*)::int AS orders, SUM(o."totalInPaise")::float8 AS revenue
    FROM "Order" o WHERE ${placed(storeId, p)} AND ${received} AND COALESCE(TRIM(o."shippingAddress"->>'city'), '') <> '' GROUP BY 1 ORDER BY orders DESC, city LIMIT ${take}`;
}

/** Buyers of the period; "returning" had an order with this store before the period began or a second one in it. */
export async function buyerCounts(storeId: string, p: Period): Promise<{ buyers: number; returning: number }> {
  const [row] = await prisma.$queryRaw<{ buyers: number; returning: number }[]>`
    WITH b AS (SELECT o."customerId" AS id, COUNT(*) AS n FROM "Order" o WHERE ${placed(storeId, p)} AND ${received} AND o."customerId" IS NOT NULL GROUP BY 1)
    SELECT COUNT(*)::int AS buyers, COUNT(*) FILTER (WHERE b.n > 1 OR EXISTS (SELECT 1 FROM "Order" o WHERE o."storeId" = ${storeId} AND o."customerId" = b.id AND ${received} AND o."placedAt" < ${rangeOf(p).gte}))::int AS returning FROM b`;
  return row;
}

export type Funnel = { visits: number; product: number; bag: number; checkout: number; purchase: number };
/** Null when no visit was recorded, so that the screen can say so instead of showing zeros (AC-ANA-02). */
export async function funnelReport(storeId: string, p: Period): Promise<Funnel | null> {
  const { gte, lt } = rangeOf(p);
  const [[events], purchase] = await Promise.all([
    prisma.$queryRaw<Omit<Funnel, "purchase">[]>`
      SELECT COUNT(DISTINCT "sessionId")::int AS visits, COUNT(DISTINCT "sessionId") FILTER (WHERE "eventType" = 'PRODUCT_VIEW')::int AS product,
        COUNT(DISTINCT "sessionId") FILTER (WHERE "eventType" = 'ADD_TO_CART')::int AS bag, COUNT(DISTINCT "sessionId") FILTER (WHERE "eventType" = 'CHECKOUT_START')::int AS checkout
      FROM "AnalyticsEvent" WHERE "storeId" = ${storeId} AND "createdAt" >= ${gte} AND "createdAt" < ${lt}`,
    prisma.order.count({ where: { storeId, source: "STOREFRONT", placedAt: { gte, lt }, status: { notIn: ["PENDING_PAYMENT", "FAILED"] } } }),
  ]);
  return events.visits === 0 ? null : { ...events, purchase };
}
