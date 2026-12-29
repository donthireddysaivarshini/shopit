import type { Collection, Prisma } from "@/generated/prisma/client";
import {
  collectionRulesSchema,
  SALES_WINDOW_DAYS,
  SYSTEM_COLLECTIONS,
  type CollectionCondition,
  type CollectionRules,
} from "@/lib/catalog/collection-rules";
import { prisma } from "@/lib/db";

type Tx = Prisma.TransactionClient;
const DAY_MS = 86_400_000;

export async function createSystemCollectionsTx(tx: Tx, storeId: string): Promise<void> {
  await tx.collection.createMany({
    data: SYSTEM_COLLECTIONS.map(({ slug, name, sortMode, rules }) => ({ storeId, slug, name, sortMode, rules, type: "SMART", isSystem: true })),
    skipDuplicates: true,
  });
}

/** A shopper can buy at least one piece: of a variant that is for sale, or of a product without variants. */
export const inStockWhere: Prisma.ProductWhereInput = {
  OR: [
    { trackInventory: false },
    { continueSellingOutOfStock: true },
    { variants: { some: { isActive: true, inventory: { gt: 0 } } } },
    { variants: { none: { isActive: true } }, inventory: { gt: 0 } },
  ],
};

function conditionWhere(condition: CollectionCondition, now: Date): Prisma.ProductWhereInput {
  switch (condition.field) {
    case "tag":
      return { tags: { has: condition.value } };
    case "category":
      return { OR: [{ categoryId: condition.value }, { category: { parentId: condition.value } }] };
    case "brand":
      return { brand: { equals: condition.value, mode: "insensitive" } };
    case "productType":
      return { productType: { equals: condition.value, mode: "insensitive" } };
    case "price":
      return { priceInPaise: { [condition.op]: condition.value } };
    case "createdWithinDays":
      return { publishedAt: { gte: new Date(now.getTime() - condition.value * DAY_MS) } };
    case "discounted":
      return { mrpInPaise: { gt: prisma.product.fields.priceInPaise } };
    case "inStock":
      return inStockWhere;
    case "unitsSold":
      return { salesCount: { gte: condition.value } };
  }
}

/** Only products a shopper can see, and only of this store, whatever the rules say. */
export function collectionProductWhere(storeId: string, rules: CollectionRules, now = new Date()): Prisma.ProductWhereInput {
  const conditions = rules.conditions.map((c) => conditionWhere(c, now));
  return {
    storeId,
    deletedAt: null,
    status: "ACTIVE",
    isActive: true,
    AND: [rules.match === "ANY" ? { OR: conditions } : { AND: conditions }],
  };
}

const ORDER: Record<string, Prisma.ProductOrderByWithRelationInput[]> = {
  NEWEST: [{ publishedAt: { sort: "desc", nulls: "last" } }, { id: "asc" }],
  BEST_SELLING: [{ salesCount: "desc" }, { publishedAt: { sort: "desc", nulls: "last" } }, { id: "asc" }],
  PRICE_ASC: [{ priceInPaise: "asc" }, { id: "asc" }],
  PRICE_DESC: [{ priceInPaise: "desc" }, { id: "asc" }],
};

/**
 * Brings the stored members and their order up to date, so shop pages only read "position".
 * Pinned products come first and stay, whatever the rules say. Safe to run at any time.
 */
export async function refreshCollection(collection: Pick<Collection, "id" | "storeId" | "type" | "rules" | "sortMode">): Promise<void> {
  if (collection.type !== "SMART" && !ORDER[collection.sortMode]) return;
  const rules = collectionRulesSchema.safeParse(collection.rules);

  await prisma.$transaction(async (tx) => {
    // One refresh at a time per collection; the later one works with the newer data.
    await tx.$executeRaw`SELECT 1 FROM "Collection" WHERE id = ${collection.id} FOR UPDATE`;
    const members = await tx.productCollection.findMany({ where: { collectionId: collection.id }, orderBy: { position: "asc" } });
    const pinned = collection.type === "SMART" ? members.filter((m) => m.pinned).map((m) => m.productId) : [];
    const where: Prisma.ProductWhereInput | null =
      collection.type !== "SMART"
        ? { storeId: collection.storeId, id: { in: members.map((m) => m.productId) } }
        : rules.success
          ? collectionProductWhere(collection.storeId, rules.data)
          : null;
    const matching = where
      ? await tx.product.findMany({ where, orderBy: ORDER[collection.sortMode] ?? ORDER.NEWEST, select: { id: true } })
      : [];
    const wanted = [...pinned, ...matching.map((p) => p.id).filter((id) => !pinned.includes(id))];

    const current = members.map((m) => m.productId);
    if (wanted.length === current.length && wanted.every((id, i) => id === current[i] && members[i].position === i)) return;
    await tx.productCollection.deleteMany({ where: { collectionId: collection.id } });
    const pins = new Set(pinned);
    await tx.productCollection.createMany({
      data: wanted.map((productId, position) => ({ collectionId: collection.id, productId, position, pinned: pins.has(productId) })),
    });
  }, { timeout: 20_000 });
}

/** After a change in the catalogue. A failure must not undo what the merchant saved; the hourly job repeats it. */
export async function refreshStoreCollections(storeId: string): Promise<void> {
  try {
    const collections = await prisma.collection.findMany({ where: { storeId } });
    for (const collection of collections) await refreshCollection(collection);
  } catch (err) {
    console.error("[collections] refresh failed for store", storeId, err instanceof Error ? err.message : err);
  }
}

/** Units sold in the last 90 days, without cancelled, failed, refunded and unpaid orders. */
export async function updateSalesCounts(now = new Date()): Promise<number> {
  const since = new Date(now.getTime() - SALES_WINDOW_DAYS * DAY_MS);
  // Raw on purpose: "updatedAt" must not move, or open product forms would be refused.
  return prisma.$executeRaw`
    WITH sold AS (
      SELECT i."productId" AS id, SUM(i.quantity)::int AS units
      FROM "OrderItem" i JOIN "Order" o ON o.id = i."orderId"
      WHERE o."createdAt" >= ${since} AND i."productId" IS NOT NULL
        AND o.status NOT IN ('PENDING_PAYMENT', 'CANCELLED', 'FAILED', 'REFUNDED', 'RETURNED')
      GROUP BY i."productId"
    )
    UPDATE "Product" p SET "salesCount" = COALESCE(s.units, 0)
    FROM "Product" q LEFT JOIN sold s ON s.id = q.id
    WHERE p.id = q.id AND p."salesCount" <> COALESCE(s.units, 0)`;
}

/** Hourly job: time passes and things sell, so automatic collections change without anybody saving. */
export async function refreshAllCollections(): Promise<{ stores: number }> {
  await updateSalesCounts();
  const stores = await prisma.store.findMany({ where: { collections: { some: {} } }, select: { id: true } });
  for (const store of stores) await refreshStoreCollections(store.id);
  return { stores: stores.length };
}
