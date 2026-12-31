import Link from "next/link";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { DishList, type DishRow } from "@/components/dashboard/food/dish-list";
import { MenuTabs } from "@/components/dashboard/food/menu-tabs";
import { Button } from "@/components/ui/button";
import { parseCustomFieldValues } from "@/lib/custom-fields";
import { checkPagePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { formatPaise } from "@/lib/money";
import { readServingTimes, servedText } from "@/lib/ordering/hours";
import { hasStorePermission } from "@/lib/rbac";
import { readOrderingSettings } from "@/lib/store-settings";

export const metadata = { title: "Menu" };

/** The menu as the kitchen thinks of it: categories with dishes, and what is finished for today. */
export default async function MenuPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const ctx = await checkPagePermission(storeId, "CATALOG_READ");
  if (!ctx.allowed) return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="see the menu" />;
  const canWrite = hasStorePermission(ctx.role, "CATALOG_WRITE");
  const [categories, products] = await Promise.all([
    prisma.category.findMany({ where: { storeId }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true, isVisible: true } }),
    prisma.product.findMany({
      where: { storeId, deletedAt: null, status: { not: "ARCHIVED" } }, orderBy: [{ publishedAt: { sort: "desc", nulls: "last" } }, { name: "asc" }], take: 500,
      include: { media: { orderBy: { position: "asc" }, take: 1, include: { media: { select: { url: true } } } }, variants: { where: { isActive: true } }, modifierGroups: { orderBy: { sortOrder: "asc" }, include: { group: { select: { name: true } } } } },
    }),
  ]);
  const now = new Date();
  const toRow = (p: (typeof products)[number]): DishRow => {
    const prices = p.variants.map((v) => v.priceInPaise ?? p.priceInPaise + v.priceAdjustmentInPaise);
    const times = readServingTimes(p.servingTimes);
    return {
      id: p.id, name: p.name, photo: p.media[0]?.media.url ?? null, diet: String(parseCustomFieldValues(p.customFields).dietary ?? ""), choices: p.modifierGroups.map((g) => g.group.name), serving: times ? servedText(times) : "",
      price: new Set(prices).size > 1 ? `${formatPaise(Math.min(...prices))} to ${formatPaise(Math.max(...prices))}` : formatPaise(prices[0] ?? p.priceInPaise), soldOut: p.soldOutUntil !== null && p.soldOutUntil > now, hidden: p.status !== "ACTIVE",
    };
  };
  const parts = [...categories.map((c) => ({ id: c.id, name: c.name, note: c.isVisible ? "" : "Hidden from shoppers", rows: products.filter((p) => p.categoryId === c.id).map(toRow) })), { id: "none", name: "Without a category", note: "Shoppers do not see these on the menu", rows: products.filter((p) => !p.categoryId).map(toRow) }].filter((p) => p.rows.length > 0);
  return (
    <div className="max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold tracking-tight">Menu</h1>
        {canWrite && <div className="flex gap-3"><Link href={`/dashboard/stores/${storeId}/categories`} className="inline-flex min-h-11 items-center text-sm underline underline-offset-4">Categories</Link><Link href={`/dashboard/stores/${storeId}/products/new`}><Button>Add a dish</Button></Link></div>}
      </div>
      <MenuTabs storeId={storeId} />
      {readOrderingSettings(ctx.store.settings).mode !== "FRESH" && (
        <p className="rounded-xl border border-neutral-300 bg-white p-4 text-sm">Your shop sends packed food in parcels. Do you cook to order? <Link href={`/dashboard/stores/${storeId}/menu/ordering`} className="underline">Switch on opening hours, pickup and delivery times</Link>.</p>
      )}
      {parts.length === 0 && <p className="text-sm">No dishes yet. Add a category such as Pizza, then your first dish.</p>}
      {parts.map((part) => (
        <section key={part.id} aria-labelledby={`part-${part.id}`}>
          <h2 id={`part-${part.id}`} className="mb-2 text-lg font-semibold">{part.name}{part.note && <span className="ml-3 text-sm font-normal text-neutral-600">{part.note}</span>}</h2>
          <DishList storeId={storeId} dishes={part.rows} canWrite={canWrite} />
        </section>
      ))}
    </div>
  );
}
