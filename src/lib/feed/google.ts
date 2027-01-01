import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { PRODUCT_COLOUR_OPTION } from "@/lib/catalog/limits";
import { PHOTO_OPTIONS, photoOptions } from "@/lib/catalog/photo-options";
import { ownPhotos } from "@/lib/catalog/variant-picker";
import { prisma } from "@/lib/db";
import { escapeXml } from "@/lib/seo";
import { plainExcerpt } from "@/lib/storefront-seo";

/** Product feed for Google Merchant Center: one item for each variant (INTEGRATION_ARCHITECTURE §9, IN-33). */
export const FEED_PROVIDER = "GOOGLE_MERCHANT_FEED";
export const GENDERS = ["male", "female", "unisex"] as const;
export const AGE_GROUPS = ["adult", "kids", "toddler", "infant", "newborn"] as const;
export const feedSettingsSchema = z.object({ gender: z.enum(["", ...GENDERS]).catch(""), ageGroup: z.enum(["", ...AGE_GROUPS]).catch(""), googleCategory: z.string().trim().max(200).catch("") });
export type FeedSettings = z.infer<typeof feedSettingsSchema>;

const include = {
  variants: { where: { isActive: true }, orderBy: { sortOrder: "asc" } }, category: { select: { name: true, parent: { select: { name: true } } } },
  media: { orderBy: { position: "asc" }, include: { media: { select: { url: true, kind: true } }, shownFor: PHOTO_OPTIONS } },
} satisfies Prisma.ProductInclude;
export type FeedProduct = Prisma.ProductGetPayload<{ include: typeof include }>;

/** Digits of a real barcode, with the right last digit; anything else would make Google refuse the item. */
export function validGtin(raw: string | null | undefined): string | null {
  const code = raw?.replace(/[\s-]/g, "") ?? "";
  if (!/^(\d{8}|\d{12,14})$/.test(code)) return null;
  const sum = [...code.slice(0, -1)].reverse().reduce((s, d, i) => s + Number(d) * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === Number(code.at(-1)) ? code : null;
}

const money = (paise: number) => `${(paise / 100).toFixed(2)} INR`;
const find = (options: Record<string, string>, name: RegExp) => Object.entries(options).find(([k]) => name.test(k))?.[1];

/** The items of one product as name and value pairs, or the reason why it is left out. */
export function toFeedItems(p: FeedProduct, store: { name: string; origin: string }, defaults: FeedSettings): { items: [string, string][][]; problem: string | null; missing: string[] } {
  const photos = p.media.filter((m) => m.media.kind === "IMAGE").map((m) => ({ ...m, options: photoOptions(m) }));
  if (photos.length === 0) return { items: [], problem: "no photo", missing: [] };
  const custom = (p.customFields && typeof p.customFields === "object" ? p.customFields : {}) as Record<string, unknown>;
  const own = <T extends string>(key: string, allowed: readonly T[], fallback: T | ""): T | "" => allowed.find((a) => a === String(custom[key] ?? "").trim().toLowerCase()) ?? fallback;
  const gender = own("gender", GENDERS, defaults.gender);
  const ageGroup = own("age_group", AGE_GROUPS, defaults.ageGroup);
  const googleCategory = String(custom.google_product_category ?? "").trim() || defaults.googleCategory;
  const type = p.productType || [p.category?.parent?.name, p.category?.name].filter(Boolean).join(" > ");
  const url = (path: string) => (/^https?:/.test(path) ? path : `${store.origin}${path}`);
  const sellsWithoutStock = !p.trackInventory || p.continueSellingOutOfStock;
  const missing = new Set<string>();

  const rows = p.variants.length > 0 ? p.variants : [null];
  const items = rows.map((v): [string, string][] => {
    const saved = v?.optionValues && typeof v.optionValues === "object" && !Array.isArray(v.optionValues) ? (v.optionValues as Record<string, string>) : {};
    const options = !v ? {} : Object.keys(saved).length > 0 ? saved : { [v.optionName]: v.optionValue };
    const colour = find(options, PRODUCT_COLOUR_OPTION);
    const size = find(options, /size/i);
    // Photos of this variant first, then the general ones; never a photo of another colour.
    const pictures = [...ownPhotos(photos, options), ...photos.filter((m) => Object.keys(m.options).length === 0)];
    const shown = (pictures.length > 0 ? pictures : photos).map((m) => url(m.media.url));
    const price = v ? v.priceInPaise ?? p.priceInPaise + v.priceAdjustmentInPaise : p.priceInPaise;
    const mrp = v?.mrpInPaise ?? p.mrpInPaise;
    const gtin = validGtin(v ? v.barcode : p.barcode);
    const sku = v ? v.sku : p.sku;
    for (const [name, value] of [["colour", colour], ["size", size], ["gender", gender], ["age group", ageGroup]] as const) if (!value) missing.add(name);
    return [
      ["id", v?.id ?? p.id], ...(v ? [["item_group_id", p.id] as [string, string]] : []),
      ["title", [p.name, ...Object.values(options)].join(" - ").slice(0, 150)], ["description", plainExcerpt(p.description || p.name, 5000)],
      ["link", `${store.origin}/products/${p.slug}${v ? `?variant=${v.id}` : ""}`], ["image_link", shown[0]], ...shown.slice(1, 11).map((s): [string, string] => ["additional_image_link", s]),
      ["availability", sellsWithoutStock || (v?.inventory ?? p.inventory) > 0 ? "in_stock" : "out_of_stock"],
      ["price", money(mrp && mrp > price ? mrp : price)], ...(mrp && mrp > price ? [["sale_price", money(price)] as [string, string]] : []),
      ["condition", "new"], ["brand", p.brand || store.name], ...(gtin ? [["gtin", gtin] as [string, string]] : sku ? [["mpn", sku] as [string, string]] : [["identifier_exists", "no"] as [string, string]]),
      ...(([["color", colour], ["size", size], ["gender", gender], ["age_group", ageGroup], ["google_product_category", googleCategory], ["product_type", type]] as const).flatMap(([k, value]) => (value ? [[k, value] as [string, string]] : []))),
    ];
  });
  return { items, problem: null, missing: [...missing] };
}

const PAGE = 200;
async function* products(storeId: string): AsyncGenerator<FeedProduct[]> {
  for (let cursor: string | undefined; ; ) {
    const page = await prisma.product.findMany({ where: { storeId, status: "ACTIVE", isActive: true, deletedAt: null, isSample: false }, orderBy: { id: "asc" }, take: PAGE, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}), include });
    yield page;
    if (page.length < PAGE) return;
    cursor = page[page.length - 1].id;
  }
}

export async function* feedXml(store: { id: string; name: string; origin: string }, settings: FeedSettings): AsyncGenerator<string> {
  yield `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0"><channel><title>${escapeXml(store.name)}</title><link>${escapeXml(store.origin)}</link><description>${escapeXml(store.name)}</description>\n`;
  for await (const page of products(store.id)) {
    yield page.flatMap((p) => toFeedItems(p, store, settings).items).map((item) => `<item>${item.map(([k, v]) => `<g:${k}>${escapeXml(clean(v))}</g:${k}>`).join("")}</item>\n`).join("");
  }
  yield "</channel></rss>\n";
}
/** Characters that XML forbids, for example from a pasted text. */
const clean = (text: string) => text.replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, "");

export type FeedHealth = { items: number; left: { id: string; name: string; reason: string }[]; incomplete: { id: string; name: string; missing: string[] }[]; incompleteCount: number; leftCount: number };
export async function feedHealth(store: { id: string; name: string; origin: string }, settings: FeedSettings): Promise<FeedHealth> {
  const health: FeedHealth = { items: 0, left: [], incomplete: [], incompleteCount: 0, leftCount: 0 };
  for await (const page of products(store.id)) for (const p of page) {
    const { items, problem, missing } = toFeedItems(p, store, settings);
    health.items += items.length;
    if (problem && (health.leftCount += 1) <= 20) health.left.push({ id: p.id, name: p.name, reason: problem });
    if (missing.length > 0 && (health.incompleteCount += 1) <= 20) health.incomplete.push({ id: p.id, name: p.name, missing });
  }
  return health;
}
