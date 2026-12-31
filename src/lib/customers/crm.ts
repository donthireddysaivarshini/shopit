import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";

export const CUSTOMER_SORTS = { recent: "Last order", spent: "Most spent", orders: "Most orders", new: "Newest" } as const;
export type CustomerFilter = { q: string; kind: "" | "account" | "guest"; consent: boolean; tag: string; sort: keyof typeof CUSTOMER_SORTS };
export type CustomerRow = {
  id: string; name: string | null; email: string | null; phone: string | null; hasAccount: boolean; acceptsMarketing: boolean; status: string; tags: string[]; createdAt: Date;
  orders: number; spentInPaise: number; lastOrderAt: Date | null;
};

export function readCustomerFilter(raw: Record<string, string | string[] | undefined>): CustomerFilter {
  const text = (key: string, max = 100) => (typeof raw[key] === "string" ? (raw[key] as string).trim().slice(0, max) : "");
  const kind = text("kind");
  const sort = text("sort");
  return { q: text("q"), kind: kind === "account" || kind === "guest" ? kind : "", consent: text("consent") === "1", tag: text("tag", 40), sort: sort in CUSTOMER_SORTS ? (sort as CustomerFilter["sort"]) : "recent" };
}
export const customerQuery = (f: CustomerFilter, more: Record<string, string> = {}): string =>
  new URLSearchParams(Object.entries({ q: f.q, kind: f.kind, consent: f.consent ? "1" : "", tag: f.tag, sort: f.sort === "recent" ? "" : f.sort, ...more }).filter(([, v]) => v !== "")).toString();

const where = (storeId: string, f: CustomerFilter) => {
  const like = `%${f.q.replace(/[\\%_]/g, "\\$&")}%`;
  return Prisma.join([
    Prisma.sql`c."storeId" = ${storeId}`,
    ...(f.q ? [Prisma.sql`(c.name ILIKE ${like} OR c.email ILIKE ${like} OR c.phone LIKE ${like})`] : []),
    ...(f.kind ? [Prisma.sql`c."hasAccount" = ${f.kind === "account"}`] : []),
    ...(f.consent ? [Prisma.sql`c."acceptsMarketing"`] : []),
    ...(f.tag ? [Prisma.sql`${f.tag} = ANY(c.tags)`] : []),
  ], " AND ");
};
const ORDER = {
  recent: Prisma.sql`"lastOrderAt" DESC NULLS LAST`, spent: Prisma.sql`"spentInPaise" DESC`, orders: Prisma.sql`orders DESC`, new: Prisma.sql`c."createdAt" DESC`,
};

/** "Spent" is money received minus refunds, the same as in the sales report. Cancelled orders are not counted as orders. */
export function listCustomers(storeId: string, f: CustomerFilter, page: { skip: number; take: number }): Promise<CustomerRow[]> {
  return prisma.$queryRaw<CustomerRow[]>`
    SELECT c.id, c.name, c.email, c.phone, c."hasAccount", c."acceptsMarketing", c.status, c.tags, c."createdAt", COALESCE(s.orders, 0) AS orders, COALESCE(s.spent, 0)::float8 AS "spentInPaise", s.last AS "lastOrderAt"
    FROM "Customer" c LEFT JOIN LATERAL (
      SELECT COUNT(*) FILTER (WHERE o.status NOT IN ('CANCELLED', 'FAILED', 'PENDING_PAYMENT'))::int AS orders, MAX(o."placedAt") FILTER (WHERE o.status NOT IN ('CANCELLED', 'FAILED', 'PENDING_PAYMENT')) AS last,
        COALESCE(SUM(o."totalInPaise") FILTER (WHERE o."paymentStatus" IN ('PAID', 'PARTIALLY_REFUNDED', 'REFUNDED', 'COD_COLLECTED')), 0)
          - COALESCE((SELECT SUM(r."amountInPaise") FROM "Refund" r JOIN "Order" x ON x.id = r."orderId" WHERE x."customerId" = c.id AND x."storeId" = c."storeId" AND r.status = 'PROCESSED'), 0) AS spent
      FROM "Order" o WHERE o."customerId" = c.id AND o."storeId" = c."storeId"
    ) s ON true WHERE ${where(storeId, f)} ORDER BY ${ORDER[f.sort]}, c.id LIMIT ${page.take} OFFSET ${page.skip}`;
}
export async function countCustomers(storeId: string, f: CustomerFilter): Promise<number> {
  const [{ n }] = await prisma.$queryRaw<{ n: number }[]>`SELECT COUNT(*)::int AS n FROM "Customer" c WHERE ${where(storeId, f)}`;
  return n;
}
export async function customerTags(storeId: string): Promise<string[]> {
  return (await prisma.$queryRaw<{ tag: string }[]>`SELECT DISTINCT UNNEST(tags) AS tag FROM "Customer" WHERE "storeId" = ${storeId} ORDER BY 1 LIMIT 200`).map((r) => r.tag);
}

/** Removes the person; orders and invoices stay, because tax law asks for them (AUTHENTICATION §4.5). */
export async function anonymiseCustomerTx(tx: Prisma.TransactionClient, customer: { id: string; storeId: string; emailNormalized: string | null }): Promise<void> {
  const own = { customerId: customer.id };
  await tx.customerAddress.deleteMany({ where: own });
  await tx.wishlistItem.deleteMany({ where: own });
  await tx.cart.deleteMany({ where: own });
  await tx.customerIdentity.deleteMany({ where: own });
  if (customer.emailNormalized) {
    await tx.newsletterSubscriber.deleteMany({ where: { storeId: customer.storeId, email: customer.emailNormalized } });
    await tx.productAlert.deleteMany({ where: { storeId: customer.storeId, email: customer.emailNormalized } });
  }
  // The opinion stays, the person behind it does not.
  await tx.reviewMedia.deleteMany({ where: { review: own } });
  await tx.review.updateMany({ where: own, data: { authorName: "Customer", authorLocation: null } });
  await tx.customer.update({
    where: { id: customer.id },
    data: {
      name: "Deleted customer", firstName: null, lastName: null, email: null, emailNormalized: null, emailVerifiedAt: null, phone: null, phoneVerifiedAt: null, passwordHash: null,
      hasAccount: false, acceptsMarketing: false, notes: null, tags: [], sessionVersion: { increment: 1 }, deletedAt: new Date(),
    },
  });
}
