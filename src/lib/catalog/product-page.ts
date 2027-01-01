import type { Prisma } from "@/generated/prisma/client";
import { findProductCards, toResolvedImage } from "@/lib/catalog/product-cards";
import { PHOTO_OPTIONS, photoOptions } from "@/lib/catalog/photo-options";
import { CHOICE_GROUPS } from "@/lib/catalog/choices";
import type { PickerOption, PickerVariant } from "@/lib/catalog/variant-picker";
import { reviewsAreOn } from "@/lib/review-service";
import { prisma } from "@/lib/db";
import type { ProductCardData, ResolvedImage } from "@/templates/core/settings";

export const MAX_PER_LINE = 10;
const VISIBLE = { status: "ACTIVE" as const, isActive: true, deletedAt: null };

const include = {
  variants: { where: { isActive: true }, orderBy: { sortOrder: "asc" } },
  options: { orderBy: { position: "asc" }, include: { values: { orderBy: { position: "asc" } } } },
  media: { orderBy: { position: "asc" }, include: { media: true, shownFor: PHOTO_OPTIONS } },
  faqs: { orderBy: { sortOrder: "asc" } },
  modifierGroups: CHOICE_GROUPS,
  sizeChart: true,
  category: { include: { parent: true } },
} satisfies Prisma.ProductInclude;

export type ProductPhoto = ResolvedImage & { id: string; /** The choices it shows; empty when it fits all. */ options: Record<string, string>; videoUrl?: string };
export type Purchase = {
  options: PickerOption[];
  variants: PickerVariant[];
  /** For a product without variants. */
  single: Omit<PickerVariant, "id" | "options"> | null;
};

export async function loadProductPage(storeId: string, slug: string, lowStockFrom: number) {
  const product = await prisma.product.findFirst({ where: { storeId, slug, ...VISIBLE }, include });
  if (!product) return null;
  const [holds, reviews, video] = await Promise.all([
    prisma.stockReservation.groupBy({ by: ["variantId"], where: { storeId, productId: product.id, status: "ACTIVE", expiresAt: { gt: new Date() } }, _sum: { quantity: true } }),
    reviewsAreOn(storeId).then((on) => (on ? prisma.review.groupBy({ by: ["rating"], where: { productId: product.id, status: "APPROVED" }, _count: true }) : [])),
    product.videoMediaId ? prisma.mediaAsset.findFirst({ where: { id: product.videoMediaId, storeId, kind: "VIDEO" } }) : null,
  ]);
  const held = new Map(holds.map((h) => [h.variantId, h._sum.quantity ?? 0]));
  /** Before the launch it is shown and cannot be bought, whatever the stock says. */
  const launched = (!product.launchAt || product.launchAt <= new Date()) && !(product.soldOutUntil && product.soldOutUntil > new Date());
  const unlimited = !product.trackInventory || product.continueSellingOutOfStock;
  const stock = (variantId: string | null, inventory: number) => {
    const free = Math.max(0, inventory - (held.get(variantId) ?? 0));
    // The exact number leaves the server only when the page says "Only 3 left" (SF-PDP-09).
    return { canBuy: launched && (unlimited || free > 0), max: unlimited ? MAX_PER_LINE : Math.min(free, MAX_PER_LINE), left: !unlimited && free > 0 && free <= lowStockFrom ? free : null };
  };

  const variants = product.variants.map((v): PickerVariant => {
    const saved = v.optionValues && typeof v.optionValues === "object" && !Array.isArray(v.optionValues) ? (v.optionValues as Record<string, string>) : {};
    const price = v.priceInPaise ?? product.priceInPaise + v.priceAdjustmentInPaise;
    const mrp = v.mrpInPaise ?? product.mrpInPaise;
    return {
      id: v.id, options: Object.keys(saved).length > 0 ? saved : { [v.optionName]: v.optionValue }, priceInPaise: price, mrpInPaise: mrp && mrp > price ? mrp : null,
      sku: v.sku ?? product.sku, ...stock(v.id, v.inventory),
    };
  });
  // Only values that a variant on sale really has; older products have no list of options.
  const names = [...new Set([...product.options.map((o) => o.name), ...variants.flatMap((v) => Object.keys(v.options))])].filter((name) => variants.some((v) => v.options[name]));
  const options = names.map((name): PickerOption => {
    const saved = product.options.find((o) => o.name === name)?.values ?? [];
    const used = [...new Set(variants.map((v) => v.options[name]).filter(Boolean))];
    const ordered = [...saved.filter((s) => used.includes(s.value)).map((s) => ({ value: s.value, hex: s.swatchHex })), ...used.filter((u) => !saved.some((s) => s.value === u)).map((value) => ({ value, hex: null }))];
    return { name, isColour: /colou?r|shade/i.test(name), values: ordered };
  });

  const ratingCount = reviews.reduce((sum, r) => sum + r._count, 0);
  return {
    product,
    photos: product.media.map((m): ProductPhoto => ({
      ...toResolvedImage(m.media, m.altOverride || m.media.alt || product.name),
      id: m.id,
      options: photoOptions(m),
    })),
    /** Shown after the photos of every colour. */
    video: video && { url: video.url },
    purchase: {
      options,
      variants,
      single: variants.length > 0 ? null : { priceInPaise: product.priceInPaise, mrpInPaise: product.mrpInPaise && product.mrpInPaise > product.priceInPaise ? product.mrpInPaise : null, sku: product.sku, ...stock(null, product.inventory) },
    } satisfies Purchase,
    rating: ratingCount > 0 ? { average: reviews.reduce((sum, r) => sum + r.rating * r._count, 0) / ratingCount, count: ratingCount, byStars: Object.fromEntries(reviews.map((r) => [r.rating, r._count])) as Record<number, number> } : null,
  };
}
export type ProductPageData = NonNullable<Awaited<ReturnType<typeof loadProductPage>>>;

/** Same category first, then the parent category, then best sellers (SF-PDP-17). */
export async function loadRelated(storeId: string, param: string, product: { id: string; category: { id: string; parentId: string | null } | null }, limit: number): Promise<ProductCardData[]> {
  const found: ProductCardData[] = [];
  const add = async (where: Prisma.ProductWhereInput) => {
    if (found.length >= limit) return;
    found.push(...(await findProductCards(storeId, param, { where: { ...where, id: { notIn: [product.id, ...found.map((p) => p.id)] } }, orderBy: [{ salesCount: "desc" }, { publishedAt: { sort: "desc", nulls: "last" } }, { id: "asc" }], take: limit - found.length })));
  };
  if (product.category) {
    await add({ categoryId: product.category.id });
    if (found.length < 4 && product.category.parentId) await add({ OR: [{ categoryId: product.category.parentId }, { category: { parentId: product.category.parentId } }] });
  }
  if (found.length < 4) await add({ collections: { some: { collection: { slug: "best-sellers", storeId } } } });
  return found;
}
