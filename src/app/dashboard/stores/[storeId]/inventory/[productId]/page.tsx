import Link from "next/link";
import { notFound } from "next/navigation";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { AdjustStockForm } from "@/components/dashboard/adjust-stock-form";
import { TableBody, TableContainer, TableHead } from "@/components/ui/table";
import { SELLABLE_VARIANTS } from "@/lib/catalog/sellable";
import { checkPagePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { hasStorePermission } from "@/lib/rbac";
import type { StockMovementReason } from "@/generated/prisma/client";

const REASON_LABELS: Record<StockMovementReason, string> = {
  INITIAL: "Opening stock",
  MANUAL_ADJUSTMENT: "New stock or count",
  IMPORT: "CSV import",
  ORDER_COMMITTED: "Sold",
  ORDER_CANCELLED: "Order cancelled",
  RETURN_RESTOCKED: "Returned",
  RTO_RESTOCKED: "Parcel came back",
  DAMAGE: "Damaged or lost",
  CORRECTION: "Correction",
};

export default async function ProductStockPage({ params }: { params: Promise<{ storeId: string; productId: string }> }) {
  const { storeId, productId } = await params;
  const ctx = await checkPagePermission(storeId, "CATALOG_READ");
  if (!ctx.allowed) {
    return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="view inventory" />;
  }

  const product = await prisma.product.findFirst({
    where: { id: productId, storeId, deletedAt: null },
    include: { variants: SELLABLE_VARIANTS },
  });
  if (!product) notFound();

  const [movements, allVariants] = await Promise.all([
    prisma.stockMovement.findMany({ where: { storeId, productId }, orderBy: { createdAt: "desc" }, take: 100 }),
    prisma.productVariant.findMany({ where: { productId }, select: { id: true, title: true } }),
  ]);
  const actorIds = [...new Set(movements.flatMap((m) => (m.actorUserId ? [m.actorUserId] : [])))];
  const orderIds = [...new Set(movements.flatMap((m) => (m.referenceType === "ORDER" && m.referenceId ? [m.referenceId] : [])))];
  const [actors, orders] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, name: true, email: true } }),
    prisma.order.findMany({ where: { id: { in: orderIds }, storeId }, select: { id: true, orderNumber: true } }),
  ]);
  const actorName = new Map(actors.map((a) => [a.id, a.name || a.email]));
  const orderNumber = new Map(orders.map((o) => [o.id, o.orderNumber]));
  const optionName = new Map(allVariants.map((v) => [v.id, v.title]));

  const canWrite = hasStorePermission(ctx.role, "CATALOG_WRITE");
  const items =
    product.variants.length > 0
      ? product.variants.map((v) => ({ variantId: v.id, label: v.title || `${v.optionName}: ${v.optionValue}`, onHand: v.inventory }))
      : [{ variantId: null, label: product.name, onHand: product.inventory }];

  return (
    <div className="space-y-8">
      <div>
        <Link href={`/dashboard/stores/${storeId}/inventory`} className="text-xs font-semibold text-neutral-500 hover:underline">
          ← Inventory
        </Link>
        <h1 className="mt-1 text-3xl font-extrabold text-neutral-900">{product.name}</h1>
      </div>

      <section aria-label="Stock" className="space-y-3 rounded-2xl border border-neutral-200 bg-white p-5">
        {items.map((item) => (
          <div key={item.variantId ?? "base"} className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm">
              <span className="font-medium text-neutral-900">{item.label}</span>: {item.onHand} in stock
            </p>
            {canWrite && (
              <AdjustStockForm storeId={storeId} productId={product.id} variantId={item.variantId} label={item.label} />
            )}
          </div>
        ))}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-bold text-neutral-900">History</h2>
        {movements.length === 0 ? (
          <p className="text-sm text-neutral-500">No changes yet.</p>
        ) : (
          <TableContainer>
            <TableHead>
              <tr>
                <th className="px-4 py-3">When</th>
                <th className="px-4 py-3">Option</th>
                <th className="px-4 py-3">Change</th>
                <th className="px-4 py-3">Stock after</th>
                <th className="px-4 py-3">Why</th>
                <th className="px-4 py-3">Who</th>
              </tr>
            </TableHead>
            <TableBody>
              {movements.map((m) => (
                <tr key={m.id}>
                  <td className="px-4 py-3 text-xs">
                    {m.createdAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })}
                  </td>
                  <td className="px-4 py-3 text-xs">{m.variantId ? (optionName.get(m.variantId) ?? "Removed option") : "—"}</td>
                  <td className="px-4 py-3 font-mono">{m.delta > 0 ? `+${m.delta}` : m.delta}</td>
                  <td className="px-4 py-3 font-mono">{m.balanceAfter}</td>
                  <td className="px-4 py-3 text-xs">
                    {REASON_LABELS[m.reason]}
                    {m.referenceId && orderNumber.has(m.referenceId) && ` (${orderNumber.get(m.referenceId)})`}
                    {m.note && <span className="block text-neutral-500">{m.note}</span>}
                  </td>
                  <td className="px-4 py-3 text-xs">{m.actorUserId ? (actorName.get(m.actorUserId) ?? "Former user") : "System"}</td>
                </tr>
              ))}
            </TableBody>
          </TableContainer>
        )}
      </section>
    </div>
  );
}
