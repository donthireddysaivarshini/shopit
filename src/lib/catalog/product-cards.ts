import type { Prisma } from "@/generated/prisma/client";
import { SELLABLE_PRODUCT_WHERE } from "@/lib/catalog/sellable";
import { reviewsAreOn } from "@/lib/review-service";
import { parseCustomFieldValues } from "@/lib/custom-fields";
import { prisma } from "@/lib/db";
import { storefrontPath } from "@/lib/storefront-url";
import type { ProductCardData, ResolvedImage } from "@/templates/core/settings";

const NEW_FOR_DAYS = 30;

const cardInclude = {
  media: { orderBy: { position: "asc" }, take: 2, include: { media: true } },
  variants: { where: { isActive: true }, select: { priceInPaise: true, priceAdjustmentInPaise: true, inventory: true } },
  collections: { where: { collection: { slug: "best-sellers", isActive: true } }, select: { collectionId: true } },
  modifierGroups: { take: 1, select: { groupId: true } },
  options: { select: { values: { where: { swatchHex: { not: null } }, orderBy: { position: "asc" }, select: { value: true, swatchHex: true } } } },
} satisfies Prisma.ProductInclude;

type CardRow = Prisma.ProductGetPayload<{ include: typeof cardInclude }>;

export function toResolvedImage(
  media: { url: string; alt: string; width: number | null; height: number | null; blurDataUrl: string | null },
  alt?: string | null,
  focal?: { focalX?: number; focalY?: number }
): ResolvedImage {
  return {
    url: media.url,
    alt: alt || media.alt,
    width: media.width,
    height: media.height,
    blurDataUrl: media.blurDataUrl,
    position: `${focal?.focalX ?? 50}% ${focal?.focalY ?? 50}%`,
  };
}

function toCard(p: CardRow, subdomainParam: string, ratings: Map<string, { average: number; count: number }>, now: number, marked: { key: string; label: string; unit: string | null }[]): ProductCardData {
  const prices = p.variants.map((v) => v.priceInPaise ?? p.priceInPaise + v.priceAdjustmentInPaise);
  const price = prices.length > 0 ? Math.min(...prices) : p.priceInPaise;
  const values = parseCustomFieldValues(p.customFields);
  const stock = p.variants.length > 0 ? p.variants.some((v) => v.inventory > 0) : p.inventory > 0;
  return {
    id: p.id,
    name: p.name,
    href: storefrontPath(subdomainParam, `/products/${p.slug}`),
    priceInPaise: price,
    mrpInPaise: p.mrpInPaise && p.mrpInPaise > price ? p.mrpInPaise : null,
    hasPriceRange: new Set(prices).size > 1,
    inStock: !(p.soldOutUntil && p.soldOutUntil.getTime() > now) && (!p.trackInventory || p.continueSellingOutOfStock || stock),
    isNew: p.publishedAt !== null && now - p.publishedAt.getTime() < NEW_FOR_DAYS * 86_400_000,
    isBestSeller: p.collections.length > 0,
    images: p.media.map((m) => toResolvedImage(m.media, m.altOverride || m.media.alt || p.name)),
    swatches: p.options.flatMap((o) => o.values.map((v) => ({ name: v.value, hex: v.swatchHex! }))),
    rating: ratings.get(p.id) ?? null,
    categoryId: p.categoryId,
    brand: p.brand,
    shortDescription: p.shortDescription,
    highlights: marked.flatMap(({ key, label, unit }) => {
      const value = values[key];
      return value === undefined || value === "" || value === false || value === null ? [] : [{ label, value: value === true ? "Yes" : [value, unit].filter(Boolean).join(" ") }];
    }).slice(0, 4),
    diet: typeof values.dietary === "string" && values.dietary ? values.dietary : null,
    launchAt: p.launchAt && p.launchAt.getTime() > now ? p.launchAt.toISOString() : null,
    quickAdd: p.variants.length === 0 && p.modifierGroups.length === 0,
  };
}

/** Products as shop pages show them in lists. Only products of this store that shoppers may see. */
export async function findProductCards(
  storeId: string,
  subdomainParam: string,
  query: { where?: Prisma.ProductWhereInput; orderBy?: Prisma.ProductOrderByWithRelationInput[]; skip?: number; take: number }
): Promise<ProductCardData[]> {
  const rows = await prisma.product.findMany({
    where: { AND: [query.where ?? {}], storeId, status: "ACTIVE", ...SELLABLE_PRODUCT_WHERE },
    orderBy: query.orderBy,
    skip: query.skip,
    take: query.take,
    include: cardInclude,
  });
  const reviews = rows.length && (await reviewsAreOn(storeId))
    ? await prisma.review.groupBy({ by: ["productId"], where: { productId: { in: rows.map((r) => r.id) }, status: "APPROVED" }, _avg: { rating: true }, _count: true })
    : [];
  const ratings = new Map(reviews.map((r) => [r.productId, { average: r._avg.rating ?? 0, count: r._count }]));
  const now = Date.now();
  const marked = rows.length > 0 ? await prisma.customFieldDefinition.findMany({ where: { storeId, scope: "PRODUCT", isHighlight: true }, orderBy: { sortOrder: "asc" }, select: { key: true, label: true, unit: true } }) : [];
  return rows.map((row) => toCard(row, subdomainParam, ratings, now, marked));
}
