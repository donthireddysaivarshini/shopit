import type { Prisma } from "@/generated/prisma/client";
import { cartLineKey, getCart, type CartItem } from "@/lib/cart";
import { resolveSellableLine, SELLABLE_MESSAGES } from "@/lib/catalog/sellable";
import { prisma } from "@/lib/db";
import { formatPaise } from "@/lib/money";
import type { TaxChoice } from "@/lib/gst/tax-rules";
import { readCheckoutSettings } from "@/lib/store-settings";

/**
 * The bag compared with the catalogue on every view (SF-CART-13): what can be bought, at which
 * price, and what changed. Bag page, checkout and order all start here.
 */
const include = {
  variants: { where: { isActive: true } },
  media: { orderBy: { position: "asc" }, include: { media: true, optionValue: { include: { option: true } } } },
  collections: { select: { collectionId: true } },
} satisfies Prisma.ProductInclude;
type BagProduct = Prisma.ProductGetPayload<{ include: typeof include }>;

export type BagLine = {
  key: string; productId: string; variantId: string | null; name: string; slug: string; options: Record<string, string>; label: string | null; imageUrl: string | null; imageAlt: string;
  unitPriceInPaise: number; mrpInPaise: number | null; quantity: number; max: number; sku: string | null; hsnCode: string | null; tax: TaxChoice; collectionIds: string[];
};
export type Bag = {
  lines: BagLine[];
  unavailable: { key: string; productId: string; variantId: string | null; name: string; message: string }[];
  /** What changed since the shopper last looked. */
  notices: string[];
};

function optionsOf(variant: BagProduct["variants"][number]): Record<string, string> {
  const saved = variant.optionValues && typeof variant.optionValues === "object" && !Array.isArray(variant.optionValues) ? (variant.optionValues as Record<string, string>) : {};
  return Object.keys(saved).length > 0 ? saved : { [variant.optionName]: variant.optionValue };
}

export async function checkItems(store: { id: string; settings: unknown }, items: CartItem[], options: { forStaff?: boolean } = {}): Promise<Bag> {
  const bag: Bag = { lines: [], unavailable: [], notices: [] };
  if (items.length === 0) return bag;
  const ids = [...new Set(items.map((i) => i.productId))];
  const [products, holds] = await Promise.all([
    prisma.product.findMany({ where: { id: { in: ids }, storeId: store.id }, include }),
    prisma.stockReservation.groupBy({ by: ["productId", "variantId"], where: { storeId: store.id, productId: { in: ids }, status: "ACTIVE", expiresAt: { gt: new Date() } }, _sum: { quantity: true } }),
  ]);
  const held = new Map(holds.map((h) => [cartLineKey(h.productId, h.variantId), h._sum.quantity ?? 0]));
  const maxPerItem = options.forStaff ? 99 : readCheckoutSettings(store.settings).maxPerItem;

  for (const item of items) {
    const key = cartLineKey(item.productId, item.variantId);
    const product = products.find((p) => p.id === item.productId);
    const checked = resolveSellableLine(product && options.forStaff ? { ...product, isActive: true } : product, item.variantId);
    const refuse = (message: string) => bag.unavailable.push({ key, productId: item.productId, variantId: item.variantId ?? null, name: product?.name ?? "An item", message });
    if (!product || !checked.ok) {
      refuse(checked.ok ? SELLABLE_MESSAGES.NOT_AVAILABLE : SELLABLE_MESSAGES[checked.issue]);
      continue;
    }
    const { variant, unitPriceInPaise } = checked;
    const free = !product.trackInventory || product.continueSellingOutOfStock ? Infinity : (variant?.inventory ?? product.inventory) - (held.get(key) ?? 0);
    if (free <= 0) {
      refuse("This item just sold out.");
      continue;
    }
    const max = Math.min(free, maxPerItem);
    if (item.quantity > max) bag.notices.push(free < maxPerItem ? `${product.name}: only ${free} left. We've updated your bag.` : `You can buy up to ${maxPerItem} of ${product.name}.`);
    if (item.seenPriceInPaise !== undefined && item.seenPriceInPaise !== unitPriceInPaise) {
      bag.notices.push(`The price of ${product.name} has changed from ${formatPaise(item.seenPriceInPaise)} to ${formatPaise(unitPriceInPaise)}.`);
    }
    const values = variant ? optionsOf(variant) : {};
    const photo = product.media.find((m) => m.optionValue && values[m.optionValue.option.name] === m.optionValue.value) ?? product.media[0];
    const mrp = variant?.mrpInPaise ?? product.mrpInPaise;
    bag.lines.push({
      key, productId: product.id, variantId: variant?.id ?? null, name: product.name, slug: product.slug, options: values, label: variant ? variant.title || Object.values(values).join(" / ") : null,
      imageUrl: photo?.media.url ?? variant?.imageUrl ?? product.images[0] ?? null, imageAlt: photo?.altOverride || photo?.media.alt || product.name,
      unitPriceInPaise, mrpInPaise: mrp && mrp > unitPriceInPaise ? mrp : null, quantity: Math.min(item.quantity, max), max,
      sku: variant?.sku ?? product.sku, hsnCode: product.hsnCode, tax: { taxClassKey: product.taxClassKey, gstRatePercent: product.gstRatePercent }, collectionIds: product.collections.map((c) => c.collectionId),
    });
  }
  return bag;
}

export const loadBag = async (store: { id: string; settings: unknown }): Promise<Bag> => checkItems(store, await getCart(store.id));
