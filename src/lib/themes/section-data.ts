import { findProductCards, toResolvedImage } from "@/lib/catalog/product-cards";
import { prisma } from "@/lib/db";
import { openState, timeText, WEEKDAYS, type OrderingSettings } from "@/lib/ordering/hours";
import { readOrderingSettings } from "@/lib/store-settings";
import { storefrontPath } from "@/lib/storefront-url";
import type { SectionData, SectionNeed } from "@/templates/core/define";
import type { OrderingInfo } from "@/templates/core/settings";

const MENU_DISHES = 400;

function addressLine(raw: unknown): string | null {
  const { addressLine: line, city, pincode } = (raw ?? {}) as Record<string, unknown>;
  return [line, [city, pincode].filter(Boolean).join(" ")].filter(Boolean).join(", ") || null;
}

export function toOrderingInfo(o: OrderingSettings, profile: { registeredAddress: unknown; supportPhone: string | null } | null, now = new Date()): OrderingInfo {
  const state = openState(o, now);
  const today = new Intl.DateTimeFormat("en-GB", { weekday: "long", timeZone: "Asia/Kolkata" }).format(now);
  return {
    fresh: o.mode === "FRESH", open: state.open, text: state.text, delivery: o.delivery, pickup: o.pickup, prepMinutes: o.prepMinutes,
    hours: WEEKDAYS.map((day, i) => ({ day, today: day === today, text: o.hours[i].map((s) => `${timeText(s.from)} to ${timeText(s.to)}`).join(", ") })),
    address: addressLine(profile?.registeredAddress), phone: profile?.supportPhone ?? null, fssai: o.fssai,
  };
}

export async function loadOrderingInfo(storeId: string): Promise<OrderingInfo> {
  const store = await prisma.store.findUniqueOrThrow({ where: { id: storeId }, select: { settings: true, profile: { select: { registeredAddress: true, supportPhone: true } } } });
  return toOrderingInfo(readOrderingSettings(store.settings), store.profile);
}

/** Every visible category with its dishes, in the order of the merchant. */
export async function loadMenuCard(storeId: string, param: string): Promise<NonNullable<SectionData["menu"]>> {
  const categories = await prisma.category.findMany({ where: { storeId, isVisible: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
  const [cards, media] = await Promise.all([
    findProductCards(storeId, param, { where: { categoryId: { in: categories.map((c) => c.id) } }, orderBy: [{ publishedAt: { sort: "desc", nulls: "last" } }, { id: "asc" }], take: MENU_DISHES }),
    prisma.mediaAsset.findMany({ where: { storeId, id: { in: categories.flatMap((c) => c.imageMediaId ?? []) } } }),
  ]);
  return categories.flatMap((c) => {
    const products = cards.filter((p) => p.categoryId === c.id);
    const image = media.find((m) => m.id === c.imageMediaId);
    return products.length === 0 ? [] : [{ category: { id: c.id, name: c.name, href: storefrontPath(param, `/category/${c.slug}`), image: image ? toResolvedImage(image, c.name) : null }, description: c.description ?? "", products }];
  });
}

async function loadBrands(storeId: string, param: string): Promise<NonNullable<SectionData["brands"]>> {
  const rows = await prisma.product.groupBy({
    by: ["brand"], where: { storeId, status: "ACTIVE", isActive: true, deletedAt: null, brand: { not: null } }, _count: true, orderBy: [{ _count: { brand: "desc" } }, { brand: "asc" }], take: 24,
  });
  return rows.flatMap((r) => (r.brand ? [{ name: r.brand, count: r._count, href: storefrontPath(param, `/products?brand=${encodeURIComponent(r.brand.toLowerCase())}`) }] : []));
}

export async function loadSectionData(storeId: string, param: string, needs: ReadonlySet<SectionNeed>): Promise<SectionData> {
  const [menu, brands, ordering] = await Promise.all([
    needs.has("menu") ? loadMenuCard(storeId, param) : undefined,
    needs.has("brands") ? loadBrands(storeId, param) : undefined,
    needs.has("ordering") ? loadOrderingInfo(storeId) : undefined,
  ]);
  return { menu, brands, ordering, catalog: storefrontPath(param, "/products") };
}
