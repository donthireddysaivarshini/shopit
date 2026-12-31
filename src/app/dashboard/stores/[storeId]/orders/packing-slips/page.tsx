import { AccessDenied } from "@/components/dashboard/access-denied";
import { PrintButton } from "@/components/dashboard/print-button";
import { checkPagePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { receivingText } from "@/lib/ordering/hours";

export const metadata = { title: "Packing slips" };

/** What to put in the parcel, without prices. */
export default async function PackingSlipsPage({ params, searchParams }: { params: Promise<{ storeId: string }>; searchParams: Promise<{ ids?: string }> }) {
  const [{ storeId }, sp] = await Promise.all([params, searchParams]);
  const ctx = await checkPagePermission(storeId, "ORDERS_READ");
  if (!ctx.allowed) return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="print packing slips" />;
  const ids = String(sp.ids ?? "").split(",").filter(Boolean).slice(0, 50);
  const orders = await prisma.order.findMany({ where: { storeId, id: { in: ids } }, include: { items: { orderBy: { id: "asc" } } }, orderBy: { placedAt: "asc" } });
  return (
    <div>
      {/* Only the slips go on paper, not the dashboard around them. */}
      <style>{"@media print { body * { visibility: hidden } #slips, #slips * { visibility: visible } #slips { position: absolute; inset: 0 } .slip { break-after: page } }"}</style>
      <div className="mb-6 flex items-center gap-4"><h1 className="text-2xl font-bold">Packing slips</h1><PrintButton /></div>
      {orders.length === 0 && <p>No orders chosen.</p>}
      <div id="slips" className="space-y-10 bg-white text-black">
        {orders.map((order) => {
          const a = (order.shippingAddress ?? {}) as Record<string, string | null | undefined>;
          return (
            <article key={order.id} className="slip border border-neutral-300 p-8 text-sm">
              <p className="text-lg font-bold">{ctx.store.name}</p>
              <p>Order {order.orderNumber}, {order.placedAt.toLocaleDateString("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" })}</p>
              <address className="my-5 not-italic leading-relaxed">{[a.recipientName ?? order.customerName, a.addressLine, a.addressLine2, a.landmark, `${a.city ?? ""} ${a.pincode ?? ""}`, a.state, a.phone ?? order.customerPhone].filter(Boolean).map((line, i) => <span key={i} className="block">{line}</span>)}</address>
              <table className="w-full">
                <thead><tr className="border-b border-black text-left"><th className="py-2">Item</th><th>SKU</th><th className="text-right">Pieces</th></tr></thead>
                <tbody>{order.items.map((i) => <tr key={i.id} className="border-b border-neutral-300"><td className="py-2">{i.productNameSnapshot}{i.variantLabelSnapshot && ` (${i.variantLabelSnapshot})`}{i.note && <span className="block italic">“{i.note}”</span>}</td><td>{i.skuSnapshot}</td><td className="text-right">{i.quantity}</td></tr>)}</tbody>
              </table>
              {receivingText(order) && <p className="mt-4 font-bold">{receivingText(order)}</p>}
              {order.customerNote && <p className="mt-4">Note from the customer: {order.customerNote}</p>}
            </article>
          );
        })}
      </div>
    </div>
  );
}
