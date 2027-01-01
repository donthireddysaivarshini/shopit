import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { getStoreCheckoutPaymentOptions } from "@/lib/payments/integrations";
import { orderWhere, readOrderFilter } from "@/lib/orders/list";
import { hasStorePermission, type StorePermission, type StoreRoleType } from "@/lib/rbac";

export type Attention = { id: string; text: string; href: string; problem: boolean };

export async function countLowStock(storeId: string): Promise<number> {
  const [{ n }] = await prisma.$queryRaw<{ n: number }[]>`
    SELECT COUNT(DISTINCT p.id)::int AS n FROM "Product" p LEFT JOIN "ProductVariant" v ON v."productId" = p.id AND v."isActive"
    WHERE p."storeId" = ${storeId} AND p.status = 'ACTIVE' AND p."deletedAt" IS NULL AND p."trackInventory" AND COALESCE(v.inventory, p.inventory) <= p."lowStockThreshold"`;
  return n;
}

/** What waits for the merchant and what is broken, only what this role can open. Used by the overview and the bell. */
export async function loadAttention(storeId: string, role: StoreRoleType, now = new Date()): Promise<Attention[]> {
  const base = `/dashboard/stores/${storeId}`;
  const orders = (tab: string) => prisma.order.count({ where: orderWhere(storeId, readOrderFilter({ tab })) });
  const week = new Date(now.getTime() - 7 * 86_400_000);
  const many = (one: string, more: string) => (n: number) => (n === 1 ? `1 ${one}` : `${n} ${more}`);
  const rows: [string, StorePermission, boolean, () => Promise<number>, (n: number) => string, string][] = [
    ["to-confirm", "ORDERS_READ", false, () => orders("TO_CONFIRM"), many("order to confirm", "orders to confirm"), "/orders?tab=TO_CONFIRM"],
    ["to-pack", "ORDERS_READ", false, () => orders("TO_PACK"), many("order to pack", "orders to pack"), "/orders?tab=TO_PACK"],
    ["to-refund", "ORDERS_READ", true, () => orders("NEEDS_REFUND"), many("order needs a refund", "orders need a refund"), "/orders?tab=NEEDS_REFUND"],
    ["returns", "ORDERS_READ", false, () => prisma.returnRequest.count({ where: { storeId, status: "REQUESTED" } }), many("return to answer", "returns to answer"), "/returns"],
    ["problems", "ORDERS_READ", false, () => prisma.problemReport.count({ where: { storeId, status: "OPEN" } }), many("problem report to answer", "problem reports to answer"), "/returns"],
    ["low-stock", "CATALOG_READ", false, () => countLowStock(storeId), many("product with little stock", "products with little stock"), "/inventory"],
    ["reviews", "CATALOG_WRITE", false, () => prisma.review.count({ where: { storeId, status: "PENDING" } }), many("review to approve", "reviews to approve"), "/reviews"],
    ["messages", "THEME_WRITE", false, () => prisma.contactSubmission.count({ where: { storeId, isRead: false } }), many("new message", "new messages"), "/inbox"],
    ["connections", "INTEGRATIONS_READ", true, () => prisma.merchantIntegration.count({ where: { storeId, isEnabled: true, lastTestStatus: "ERROR", category: { not: "PAYMENT" } } }), many("connection does not work", "connections do not work"), "/integrations"],
    ["payment-keys", "INTEGRATIONS_READ", true, () => prisma.merchantIntegration.count({ where: { storeId, isEnabled: true, lastTestStatus: "ERROR", category: "PAYMENT" } }), many("payment provider refuses your keys", "payment providers refuse your keys"), "/payments"],
    ["no-payment", "INTEGRATIONS_READ", true, async () => ((await getStoreCheckoutPaymentOptions(storeId, 0)).length === 0 ? 1 : 0), () => "No way to pay is switched on", "/payments"],
    ["emails", "SETTINGS_WRITE", true, () => prisma.notificationLog.count({ where: { storeId, status: "FAILED", createdAt: { gte: week } } }), many("email could not be sent this week", "emails could not be sent this week"), "/notifications"],
    ["domains", "DOMAINS_READ", true, () => prisma.domain.count({ where: { storeId, type: "CUSTOM", OR: [{ status: "FAILED" }, { sslStatus: "ERROR" }] } }), many("domain does not work", "domains do not work"), "/settings#domains"],
  ];
  const [found, plan] = await Promise.all([
    Promise.all(rows.filter(([, permission]) => hasStorePermission(role, permission)).map(async ([id, , problem, count, text, path]) => ({ id, problem, n: await count(), text, href: base + path }))),
    hasStorePermission(role, "BILLING_MANAGE") ? prisma.subscription.findUnique({ where: { storeId }, select: { status: true, trialEndsAt: true } }) : null,
  ]);
  const list = found.filter((f) => f.n > 0).map(({ id, problem, n, text, href }): Attention => ({ id, problem, text: text(n), href }));
  const daysLeft = plan?.status === "TRIALING" && plan.trialEndsAt ? Math.ceil((plan.trialEndsAt.getTime() - now.getTime()) / 86_400_000) : null;
  if (daysLeft !== null && daysLeft <= 3) list.push({ id: "trial", problem: true, text: daysLeft > 0 ? `Your trial ends in ${daysLeft} ${daysLeft === 1 ? "day" : "days"}` : "Your trial has ended", href: `${base}/billing` });
  if (plan && ["PAST_DUE", "PAUSED", "EXPIRED"].includes(plan.status)) list.push({ id: "plan", problem: true, text: "Your plan needs a payment", href: `${base}/billing` });
  return list.sort((x, y) => Number(y.problem) - Number(x.problem));
}

export type Hit = { label: string; detail: string; href: string };
/** For the quick search: orders, products and customers of this store, each only with its permission. */
export async function searchStore(storeId: string, role: StoreRoleType, q: string): Promise<Hit[]> {
  const base = `/dashboard/stores/${storeId}`;
  const has = { contains: q, mode: "insensitive" as const } satisfies Prisma.StringFilter;
  const [orders, products, customers] = await Promise.all([
    hasStorePermission(role, "ORDERS_READ") ? prisma.order.findMany({ where: orderWhere(storeId, readOrderFilter({ q })), orderBy: { placedAt: "desc" }, take: 5, select: { id: true, orderNumber: true, customerName: true } }) : [],
    hasStorePermission(role, "CATALOG_READ") ? prisma.product.findMany({ where: { storeId, deletedAt: null, OR: [{ name: has }, { sku: has }, { variants: { some: { sku: has } } }] }, orderBy: { name: "asc" }, take: 5, select: { id: true, name: true, status: true } }) : [],
    hasStorePermission(role, "CUSTOMERS_READ") ? prisma.customer.findMany({ where: { storeId, deletedAt: null, OR: [{ name: has }, { email: has }, { phone: has }] }, orderBy: { updatedAt: "desc" }, take: 5, select: { id: true, name: true, email: true, phone: true } }) : [],
  ]);
  return [
    ...orders.map((o) => ({ label: `Order ${o.orderNumber}`, detail: o.customerName, href: `${base}/orders/${o.id}` })),
    ...products.map((p) => ({ label: p.name, detail: `Product, ${p.status.toLowerCase()}`, href: `${base}/products/${p.id}` })),
    ...customers.map((c) => ({ label: c.name || c.email || c.phone || "Customer", detail: ["Customer", c.email].filter(Boolean).join(", "), href: `${base}/customers/${c.id}` })),
  ];
}
