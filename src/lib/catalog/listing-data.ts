import { Prisma } from "@/generated/prisma/client";
import { applyListing, optionGroup, type ListingContext, type ListingFilters, type ListingResult, type ListingRow, type ListingSort } from "@/lib/catalog/listing";
import { findProductCards } from "@/lib/catalog/product-cards";
import { prisma } from "@/lib/db";
import type { ProductCardData } from "@/templates/core/settings";

export type ListingBase =
  | { kind: "all" }
  | { kind: "collection"; id: string }
  /** The category and everything below it. */
  | { kind: "category"; ids: string[] }
  | { kind: "search"; text: string };

type RawRow = {
  id: string; price: number; mrp: number | null; brand: string | null; categoryId: string | null; publishedAt: Date | null; salesCount: number;
  /** Not launched yet, or finished for today. */
  waiting: boolean;
  untracked: boolean; inventory: number; customFields: unknown; variants: { id: string; o: Record<string, string> | null; n: string; v: string; p: number | null; a: number; m: number | null; i: number }[] | null;
};

/** The text shoppers type: one space between words, at most 100 characters (SF-SRCH-04). */
export const cleanSearch = (raw: string) => raw.normalize("NFC").replace(/\s+/g, " ").trim().slice(0, 100);
const likeText = (text: string) => text.toLowerCase().replace(/[\\%_]/g, "\\$&");

/** SQL that finds products for a search, best match first (SF-SRCH-02, 03). */
function searchParts(storeId: string, text: string) {
  const q = text.toLowerCase();
  const start = `${likeText(text)}%`;
  const inside = `%${likeText(text)}%`;
  const where = Prisma.sql`(
    lower(p.name) LIKE ${inside} OR word_similarity(${q}, lower(p.name)) >= 0.45
    OR lower(p.sku) LIKE ${start} OR ${q} = ANY(p.tags) OR lower(p.brand) LIKE ${inside}
    OR EXISTS (SELECT 1 FROM "ProductVariant" sv WHERE sv."productId" = p.id AND sv."isActive" AND lower(sv.sku) LIKE ${start})
    OR EXISTS (SELECT 1 FROM "Category" sc WHERE sc.id = p."categoryId" AND sc."storeId" = ${storeId} AND sc."isVisible" AND lower(sc.name) LIKE ${inside}))`;
  const order = Prisma.sql`(lower(p.name) = ${q}) DESC, (lower(p.name) LIKE ${start}) DESC, (lower(p.name) LIKE ${inside}) DESC, word_similarity(${q}, lower(p.name)) DESC, p."publishedAt" DESC NULLS LAST, p.id`;
  return { where, order };
}

/** Every visible product of the list, small enough to filter and count in memory. */
export async function loadListingRows(storeId: string, base: ListingBase, fieldKeys: string[] = []): Promise<ListingRow[]> {
  const search = base.kind === "search" ? searchParts(storeId, base.text) : null;
  const join = base.kind === "collection" ? Prisma.sql`JOIN "ProductCollection" pc ON pc."productId" = p.id AND pc."collectionId" = ${base.id}` : Prisma.empty;
  const extra = base.kind === "category" ? Prisma.sql`AND p."categoryId" = ANY(${base.ids})` : search ? Prisma.sql`AND ${search.where}` : Prisma.empty;
  const order = base.kind === "collection" ? Prisma.sql`pc.position, p.id` : search ? search.order : Prisma.sql`p."publishedAt" DESC NULLS LAST, p.id`;

  const [rows, holds] = await Promise.all([
    prisma.$queryRaw<RawRow[]>`
      SELECT p.id, p."priceInPaise" AS price, p."mrpInPaise" AS mrp, p.brand, p."categoryId", p."publishedAt", p."salesCount", p.inventory, p."customFields",
        (COALESCE(p."launchAt" > now(), false) OR COALESCE(p."soldOutUntil" > now(), false)) AS waiting,
        (NOT p."trackInventory" OR p."continueSellingOutOfStock") AS untracked,
        (SELECT json_agg(json_build_object('id', v.id, 'o', v."optionValues", 'n', v."optionName", 'v', v."optionValue", 'p', v."priceInPaise", 'a', v."priceAdjustmentInPaise", 'm', v."mrpInPaise", 'i', v.inventory))
           FROM "ProductVariant" v WHERE v."productId" = p.id AND v."isActive") AS variants
      FROM "Product" p ${join}
      WHERE p."storeId" = ${storeId} AND p.status = 'ACTIVE' AND p."isActive" AND p."deletedAt" IS NULL ${extra}
      ORDER BY ${order}`,
    prisma.stockReservation.groupBy({
      by: ["productId", "variantId"],
      where: { storeId, status: "ACTIVE", expiresAt: { gt: new Date() } },
      _sum: { quantity: true },
    }),
  ]);
  const held = new Map(holds.map((h) => [`${h.productId}:${h.variantId ?? ""}`, h._sum.quantity ?? 0]));

  return rows.map((p) => {
    const fields = p.customFields && typeof p.customFields === "object" ? (p.customFields as Record<string, unknown>) : {};
    return {
      id: p.id, price: p.price, mrp: p.mrp, brand: p.brand, categoryId: p.categoryId, salesCount: p.salesCount, publishedAt: p.publishedAt?.getTime() ?? 0,
      available: !p.waiting && (p.untracked || p.inventory - (held.get(`${p.id}:`) ?? 0) > 0),
      variants: (p.variants ?? []).map((v) => {
        const options = v.o && Object.keys(v.o).length > 0 ? v.o : { [v.n]: v.v };
        return {
          options: Object.fromEntries(Object.entries(options).map(([name, value]) => [optionGroup(name), String(value)])),
          price: v.p ?? p.price + v.a, mrp: v.m ?? p.mrp, available: !p.waiting && (p.untracked || v.i - (held.get(`${p.id}:${v.id}`) ?? 0) > 0),
        };
      }),
      fields: Object.fromEntries(fieldKeys.filter((k) => typeof fields[k] === "string" && fields[k]).map((k) => [k, String(fields[k])])),
    };
  });
}

export type Listing = ListingResult & {
  products: ProductCardData[];
  page: number;
  pages: number;
  /** Number of products in the list before filters. */
  unfiltered: number;
  swatches: Record<string, string>;
};

export async function getListing(input: {
  storeId: string; subdomainParam: string; base: ListingBase; filters: ListingFilters; pageSize: number; defaultSort: ListingSort;
}): Promise<Listing> {
  const { storeId, subdomainParam, base, filters, pageSize, defaultSort } = input;
  const definitions = await prisma.customFieldDefinition.findMany({ where: { storeId, scope: "PRODUCT", fieldType: "SELECT" }, select: { key: true, label: true } });
  const [rows, categories, presets, colours] = await Promise.all([
    loadListingRows(storeId, base, definitions.map((d) => d.key)),
    prisma.category.findMany({ where: { storeId, isVisible: true }, select: { id: true, slug: true, name: true } }),
    prisma.storeOptionPreset.findMany({ where: { storeId, name: { contains: "size", mode: "insensitive" } }, select: { values: true } }),
    prisma.productOptionValue.findMany({ where: { swatchHex: { not: null }, option: { product: { storeId, deletedAt: null } } }, distinct: ["value"], select: { value: true, swatchHex: true } }),
  ]);
  const context: ListingContext = {
    defaultSort,
    labels: Object.fromEntries(definitions.map((d) => [`cf_${d.key}`, d.label])),
    categories: new Map(categories.map((c) => [c.id, c])),
    sizeOrder: presets.flatMap((p) => (Array.isArray(p.values) ? (p.values as { value: string }[]).map((v) => v.value) : [])),
  };
  const result = applyListing(rows, filters, context);
  const ids = result.ids.slice((filters.page - 1) * pageSize, filters.page * pageSize);
  const cards = ids.length > 0 ? await findProductCards(storeId, subdomainParam, { where: { id: { in: ids } }, take: ids.length }) : [];
  cards.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
  return {
    ...result,
    products: cards,
    page: filters.page,
    pages: Math.max(1, Math.ceil(result.total / pageSize)),
    unfiltered: rows.length,
    swatches: Object.fromEntries(colours.map((c) => [c.value.toLowerCase(), c.swatchHex!])),
  };
}

export type Suggestions = {
  products: { name: string; href: string; priceInPaise: number; image: string | null }[];
  groups: { name: string; slug: string; kind: "category" | "collection" }[];
};

/** At most 5 products and 3 categories or collections (SF-SRCH-05). */
export async function suggest(storeId: string, subdomainParam: string, raw: string): Promise<Suggestions> {
  const text = cleanSearch(raw);
  if (text.length < 2) return { products: [], groups: [] };
  const { where, order } = searchParts(storeId, text);
  const inside = `%${likeText(text)}%`;
  const [found, groups] = await Promise.all([
    prisma.$queryRaw<{ id: string }[]>`
      SELECT p.id FROM "Product" p WHERE p."storeId" = ${storeId} AND p.status = 'ACTIVE' AND p."isActive" AND p."deletedAt" IS NULL AND ${where} ORDER BY ${order} LIMIT 5`,
    prisma.$queryRaw<Suggestions["groups"]>`
      SELECT * FROM (
        SELECT name, slug, 'category' AS kind FROM "Category" WHERE "storeId" = ${storeId} AND "isVisible" AND lower(name) LIKE ${inside}
        UNION ALL
        SELECT c.name, c.slug, 'collection' AS kind FROM "Collection" c WHERE c."storeId" = ${storeId} AND c."isActive" AND lower(c.name) LIKE ${inside}
          AND EXISTS (SELECT 1 FROM "ProductCollection" pc JOIN "Product" p ON p.id = pc."productId" WHERE pc."collectionId" = c.id AND p.status = 'ACTIVE' AND p."isActive" AND p."deletedAt" IS NULL)
      ) g ORDER BY length(name), name LIMIT 3`,
  ]);
  const ids = found.map((f) => f.id);
  const cards = ids.length > 0 ? await findProductCards(storeId, subdomainParam, { where: { id: { in: ids } }, take: 5 }) : [];
  return {
    products: cards.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)).map((c) => ({ name: c.name, href: c.href, priceInPaise: c.priceInPaise, image: c.images[0]?.url ?? null })),
    groups,
  };
}
