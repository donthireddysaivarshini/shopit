import Link from "next/link";
import clsx from "clsx";
import { checkPagePermission } from "@/lib/dal";
import { hasStorePermission } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { releaseExpiredStockReservations } from "@/lib/inventory";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { InventoryTable, type InventoryRow } from "@/components/dashboard/inventory-table";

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

  // Sweep any expired 10-minute checkout holds before displaying counts
  await releaseExpiredStockReservations();

  const now = new Date();
  const [products, activeReservations] = await Promise.all([
    prisma.product.findMany({
      where: { storeId, deletedAt: null },
      orderBy: { inventory: "asc" },
    }),
    prisma.stockReservation.groupBy({
      by: ["productId"],
      _sum: { quantity: true },
      where: { storeId, status: "ACTIVE", expiresAt: { gt: now } },
    }),
  ]);

  const reservedByProduct = new Map(activeReservations.map((r) => [r.productId, r._sum.quantity ?? 0]));
  const allRows: InventoryRow[] = products.map((p) => {
    const reservedQty = reservedByProduct.get(p.id) ?? 0;
    return {
      id: p.id,
      name: p.name,
      sku: p.sku,
      priceInPaise: p.priceInPaise,
      onHand: p.inventory,
      reservedQty,
      available: Math.max(0, p.inventory - reservedQty),
      lowStockThreshold: p.lowStockThreshold,
      trackInventory: p.trackInventory,
      continueSellingOutOfStock: p.continueSellingOutOfStock,
    };
  });

  const filter = sp.filter === "low" || sp.filter === "out" ? sp.filter : "all";
  const visibleRows = allRows.filter((r) => {
    if (filter === "out") return r.trackInventory && r.available <= 0;
    if (filter === "low") return r.trackInventory && r.available <= r.lowStockThreshold;
    return true;
  });

  const baseHref = `/dashboard/stores/${storeId}/inventory`;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-extrabold text-neutral-900">Inventory &amp; Stock Locks</h1>
        <p className="mt-1 text-sm text-neutral-500">
          Prepaid checkouts hold stock cleanly for 10 minutes using PostgreSQL row locks to eliminate overselling.
        </p>
      </div>

      <div className="flex gap-2 text-xs font-semibold">
        {[
          { key: "all", label: `All (${allRows.length})`, href: baseHref },
          {
            key: "low",
            label: `Low stock (${allRows.filter((r) => r.trackInventory && r.available <= r.lowStockThreshold).length})`,
            href: `${baseHref}?filter=low`,
          },
          {
            key: "out",
            label: `Out of stock (${allRows.filter((r) => r.trackInventory && r.available <= 0).length})`,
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
        <InventoryTable storeId={storeId} canWrite={hasStorePermission(ctx.role, "CATALOG_WRITE")} rows={visibleRows} />
      )}
    </div>
  );
}
