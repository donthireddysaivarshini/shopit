import type { Prisma, Product } from "@/generated/prisma/client";
import { parseCustomFieldValues } from "@/lib/custom-fields";

export type SortOption = "newest" | "price-asc" | "price-desc";

export function buildProductWhere(storeId: string, searchParams: Record<string, string | undefined>): Prisma.ProductWhereInput {
  const where: Prisma.ProductWhereInput = { storeId, isActive: true, deletedAt: null };

  const q = searchParams.q?.trim();
  if (q) {
    where.OR = [
      { name: { contains: q, mode: "insensitive" } },
      { sku: { contains: q, mode: "insensitive" } },
    ];
  }

  const category = searchParams.category?.trim();
  if (category) {
    // A parent shows the products of its sub-categories too.
    where.category = { isVisible: true, OR: [{ slug: category }, { parent: { slug: category, isVisible: true } }] };
  }

  const minPrice = Number(searchParams.minPrice);
  const maxPrice = Number(searchParams.maxPrice);
  if (Number.isFinite(minPrice) && minPrice > 0) {
    where.priceInPaise = { ...(where.priceInPaise as object), gte: Math.round(minPrice * 100) };
  }
  if (Number.isFinite(maxPrice) && maxPrice > 0) {
    where.priceInPaise = { ...(where.priceInPaise as object), lte: Math.round(maxPrice * 100) };
  }

  if (searchParams.inStock === "1") {
    where.AND = [
      {
        OR: [
          { trackInventory: false },
          { continueSellingOutOfStock: true },
          { inventory: { gt: 0 } },
        ],
      },
    ];
  }

  return where;
}

export function sortOrderFor(sort: string | undefined): Prisma.ProductOrderByWithRelationInput {
  switch (sort) {
    case "price-asc":
      return { priceInPaise: "asc" };
    case "price-desc":
      return { priceInPaise: "desc" };
    default:
      return { createdAt: "desc" };
  }
}

/** In-memory filter over PRODUCT-scope SELECT custom fields — e.g. ?size=500g */
export function filterByCustomFields<T extends Product>(
  products: T[],
  selectFieldKeys: string[],
  searchParams: Record<string, string | undefined>
): T[] {
  const activeFilters = selectFieldKeys
    .map((key) => [key, searchParams[key]?.trim()] as const)
    .filter(([, value]) => !!value);

  if (activeFilters.length === 0) return products;

  return products.filter((product) => {
    const values = parseCustomFieldValues(product.customFields);
    return activeFilters.every(([key, value]) => String(values[key] ?? "") === value);
  });
}
