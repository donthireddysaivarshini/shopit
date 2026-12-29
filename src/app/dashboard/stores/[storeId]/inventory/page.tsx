import Link from "next/link";
import clsx from "clsx";
import { checkPagePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { SELLABLE_VARIANTS } from "@/lib/catalog/sellable";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { InventoryTable, isLow, isOut, type InventoryRow } from "@/components/dashboard/inventory-table";

export default async function InventoryPage({
  params,
  searchParams,
}: {
  params: Promise<{ storeId: string }>;
  searchParams: Promise<{ filter?: string }>;
}) {
  const { storeId } = await params;
  const sp = await searchParams;
  const ctx = await checkPagePermission(storeId, "CATALOG_READ");
  if (!ctx.allowed) {
    return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="view inventory" />;
  }

  const [products, holds] = await Promise.all([
    prisma.product.findMany({
      where: { storeId, deletedAt: null },
      orderBy: { name: "asc" },
      include: { variants: SELLABLE_VARIANTS },
    }),
    // Expired holds are ignored here and released by the worker.
    prisma.stockReservation.groupBy({
      by: ["productId", "variantId"],
      _sum: { quantity: true },
      where: { storeId, status: "ACTIVE", expiresAt: { gt: new Date() } },
    }),
  ]);

  const heldOf = new Map(holds.map((h) => [`${h.productId}:${h.variantId ?? ""}`, h._sum.quantity ?? 0]));
  const allRows = products.flatMap((p): InventoryRow[] => {
    const base = {
      productId: p.id,
      name: p.name,
      lowStockThreshold: p.lowStockThreshold,
      trackInventory: p.trackInventory,
      continueSellingOutOfStock: p.continueSellingOutOfStock,
    };
    if (p.variants.length === 0) {
      return [{ ...base, variantId: null, option: null, sku: p.sku, onHand: p.inventory, held: heldOf.get(`${p.id}:`) ?? 0 }];
    }
    return p.variants.map((v) => ({
      ...base,
      variantId: v.id,
      option: v.title || `${v.optionName}: ${v.optionValue}`,
      sku: v.sku,
      onHand: v.inventory,
      held: heldOf.get(`${p.id}:${v.id}`) ?? 0,
    }));
  });

  const filter = sp.filter === "low" || sp.filter === "out" ? sp.filter : "all";
  const visibleRows = allRows.filter((r) => (filter === "out" ? isOut(r) : filter === "low" ? isLow(r) : true));

  const baseHref = `/dashboard/stores/${storeId}/inventory`;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-extrabold text-neutral-900">Inventory</h1>
        <p className="mt-1 text-sm text-neutral-500">
          Stock is held while a shopper pays online, and released again if they do not.
        </p>
      </div>

      <div className="flex gap-2 text-xs font-semibold">
        {[
          { key: "all", label: `All (${allRows.length})`, href: baseHref },
          {
            key: "low",
            label: `Low stock (${allRows.filter(isLow).length})`,
            href: `${baseHref}?filter=low`,
          },
          {
            key: "out",
            label: `Out of stock (${allRows.filter(isOut).length})`,
            href: `${baseHref}?filter=out`,
          },
        ].map((tab) => (
          <Link
            key={tab.key}
            href={tab.href}
            className={clsx(
              "rounded-xl px-3.5 py-2",
              filter === tab.key
                ? "bg-neutral-900 text-white"
                : "border border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-50"
            )}
          >
            {tab.label}
          </Link>
        ))}
      </div>

      {visibleRows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-neutral-300 p-12 text-center text-sm text-neutral-500">
          No products match this inventory filter.
        </div>
      ) : (
        <InventoryTable storeId={storeId} rows={visibleRows} />
      )}
    </div>
  );
}
