import { Prisma } from "@/generated/prisma/client";
import { inStockWhere } from "@/lib/catalog/collections";
import { prisma } from "@/lib/db";

export const PRODUCTS_PER_PAGE = 25;

export type ProductListQuery = { q?: string; status?: string; category?: string; collection?: string; stock?: string; tag?: string; page?: string };

/** One page of the merchant's product list. Every filter is a question to the database, never to a loaded page. */
export async function listProducts(storeId: string, query: ProductListQuery) {
  const and: Prisma.ProductWhereInput[] = [];
  const q = query.q?.trim();
  const text = (value: string) => ({ contains: value, mode: "insensitive" as const });
  if (q) and.push({ OR: [{ name: text(q) }, { sku: text(q) }, { barcode: q }, { variants: { some: { isActive: true, OR: [{ sku: text(q) }, { barcode: q }] } } }] });
  if (query.status === "ACTIVE" || query.status === "DRAFT" || query.status === "ARCHIVED") and.push({ status: query.status });
  if (query.category === "none") and.push({ categoryId: null });
  else if (query.category) and.push({ OR: [{ categoryId: query.category }, { category: { parentId: query.category } }] });
  if (query.collection) and.push({ collections: { some: { collectionId: query.collection } } });
  if (query.tag?.trim()) and.push({ tags: { has: query.tag.trim().toLowerCase() } });
  if (query.stock === "in") and.push(inStockWhere);
  if (query.stock === "out") and.push({ NOT: inStockWhere });
  if (query.stock === "low") {
    const low = await prisma.$queryRaw<{ id: string }[]>`
      SELECT p.id FROM "Product" p WHERE p."storeId" = ${storeId} AND p."trackInventory" AND p."deletedAt" IS NULL AND (
        EXISTS (SELECT 1 FROM "ProductVariant" v WHERE v."productId" = p.id AND v."isActive" AND v.inventory <= p."lowStockThreshold")
        OR (p.inventory <= p."lowStockThreshold" AND NOT EXISTS (SELECT 1 FROM "ProductVariant" v WHERE v."productId" = p.id AND v."isActive")))`;
    and.push({ id: { in: low.map((row) => row.id) } });
  }

  const where: Prisma.ProductWhereInput = { storeId, deletedAt: query.status === "DELETED" ? { not: null } : null, AND: and };
  const total = await prisma.product.count({ where });
  const pages = Math.max(1, Math.ceil(total / PRODUCTS_PER_PAGE));
  const page = Math.min(pages, Math.max(1, Math.floor(Number(query.page)) || 1));
  const items = await prisma.product.findMany({
    where,
    include: { category: { select: { name: true } }, variants: { where: { isActive: true }, select: { inventory: true } } },
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    skip: (page - 1) * PRODUCTS_PER_PAGE,
    take: PRODUCTS_PER_PAGE,
  });
  return { items, total, page, pages };
}
