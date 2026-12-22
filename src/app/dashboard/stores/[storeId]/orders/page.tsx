import { checkPagePermission } from "@/lib/dal";
import { hasStorePermission } from "@/lib/rbac";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { prisma } from "@/lib/db";
import { formatPaise } from "@/lib/money";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { updateOrderStatusAction } from "@/lib/actions/order-actions";

export default async function OrdersPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const ctx = await checkPagePermission(storeId, "ORDERS_READ");
  if (!ctx.allowed) {
    return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="view orders" />;
  }
  const canFulfill = hasStorePermission(ctx.role, "ORDERS_FULFILL");
  const canCancel = hasStorePermission(ctx.role, "ORDERS_CANCEL_REFUND");

  const orders = await prisma.order.findMany({
    where: { storeId },
    orderBy: { createdAt: "desc" },
    include: { items: true },
  });

  return (
    <div>
      <h1 className="mb-6 text-3xl font-extrabold text-neutral-900">Orders</h1>
      {orders.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-neutral-300 p-12 text-center text-neutral-500">
          No orders yet.
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-lift">
          <table className="w-full text-sm">
            <thead className="border-b border-neutral-200 bg-neutral-50 text-left text-xs uppercase text-neutral-500">
              <tr>
                <th className="px-4 py-3">Order</th>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Items</th>
                <th className="px-4 py-3">Total</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {orders.map((order) => (
                <tr key={order.id}>
                  <td className="px-4 py-3 font-mono text-xs text-neutral-900">{order.orderNumber}</td>
                  <td className="px-4 py-3">
                    <p className="font-medium text-neutral-900">{order.customerName}</p>
                    <p className="text-xs text-neutral-500">{order.customerEmail}</p>
                  </td>
                  <td className="px-4 py-3">{order.items.reduce((sum, i) => sum + i.quantity, 0)}</td>
                  <td className="px-4 py-3">{formatPaise(order.totalInPaise)}</td>
                  <td className="px-4 py-3">
                    <StatusBadge status={order.status} />
                  </td>
                  <td className="px-4 py-3 text-right">
                    {order.status === "PAID" && (canFulfill || canCancel) && (
                      <div className="flex justify-end gap-3">
                        {canFulfill && (
                          <form action={updateOrderStatusAction.bind(null, storeId, order.id, "FULFILLED")}>
                            <button type="submit" className="text-xs font-semibold text-brand-700 hover:underline">
                              Mark fulfilled
                            </button>
                          </form>
                        )}
                        {canCancel && (
                          <form action={updateOrderStatusAction.bind(null, storeId, order.id, "CANCELLED")}>
                            <button type="submit" className="text-xs font-semibold text-red-600 hover:underline">
                              Cancel
                            </button>
                          </form>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
