import Link from "next/link";
import { checkPagePermission } from "@/lib/dal";
import { hasStorePermission } from "@/lib/rbac";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { prisma } from "@/lib/db";
import { formatPaise } from "@/lib/money";
import { ORDER_STATUS_TABS } from "@/lib/orders";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { updateOrderStatusAction } from "@/lib/actions/order-actions";
import type { OrderStatus } from "@/generated/prisma/client";

const PAGE_SIZE = 20;

export default async function OrdersPage({
  params,
  searchParams,
}: {
  params: Promise<{ storeId: string }>;
  searchParams: Promise<{ status?: string; q?: string; page?: string }>;
}) {
  const { storeId } = await params;
  const sp = await searchParams;
  const ctx = await checkPagePermission(storeId, "ORDERS_READ");
  if (!ctx.allowed) {
    return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="view orders" />;
  }
  const canFulfill = hasStorePermission(ctx.role, "ORDERS_FULFILL");
  const canCancel = hasStorePermission(ctx.role, "ORDERS_CANCEL_REFUND");

  const activeStatus = (sp.status || "ALL").toUpperCase();
  const q = (sp.q || "").trim();
  const page = Math.max(1, Number.parseInt(sp.page || "1", 10) || 1);

  const whereClause = {
    storeId,
    ...(activeStatus !== "ALL" ? { status: activeStatus as OrderStatus } : {}),
    ...(q
      ? {
          OR: [
            { orderNumber: { contains: q, mode: "insensitive" as const } },
            { customerName: { contains: q, mode: "insensitive" as const } },
            { customerPhone: { contains: q, mode: "insensitive" as const } },
            { customerEmail: { contains: q, mode: "insensitive" as const } },
            { trackingNumber: { contains: q, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };

  const [orders, totalCount] = await Promise.all([
    prisma.order.findMany({
      where: whereClause,
      orderBy: { createdAt: "desc" },
      include: { items: { select: { quantity: true } } },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    prisma.order.count({ where: whereClause }),
  ]);

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const exportUrl = `/api/stores/${storeId}/orders/export?status=${encodeURIComponent(activeStatus)}&q=${encodeURIComponent(q)}`;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-extrabold text-neutral-900">Orders</h1>
          <p className="mt-0.5 text-sm text-neutral-500">{totalCount} order(s) matching filter</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={exportUrl}
            className="rounded-xl border border-neutral-300 bg-white px-3.5 py-2 text-xs font-semibold text-neutral-700 hover:bg-neutral-50"
          >
            Export CSV
          </a>
          <a
            href={`/api/stores/${storeId}/reports/gstr1`}
            className="rounded-xl border border-neutral-300 bg-white px-3.5 py-2 text-xs font-semibold text-neutral-700 hover:bg-neutral-50"
          >
            GSTR-1 CSV
          </a>
          {canFulfill && (
            <Link
              href={`/dashboard/stores/${storeId}/orders/new`}
              prefetch={false}
              className="rounded-xl bg-brand-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-brand-700"
            >
              + New manual order
            </Link>
          )}
        </div>
      </div>

      {/* Status filter tabs */}
      <div className="flex flex-wrap gap-1.5">
        {ORDER_STATUS_TABS.map((tab) => {
          const active = activeStatus === tab.key;
          const href = `/dashboard/stores/${storeId}/orders?status=${tab.key}${q ? `&q=${encodeURIComponent(q)}` : ""}`;
          return (
            <Link
              key={tab.key}
              href={href}
              prefetch={false}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                active
                  ? "bg-brand-600 text-white"
                  : "border border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-50"
              }`}
            >
              {tab.label}
            </Link>
          );
        })}
      </div>

      {/* Search bar */}
      <form method="GET" className="flex max-w-md gap-2">
        <input type="hidden" name="status" value={activeStatus} />
        <input
          type="search"
          name="q"
          defaultValue={q}
          placeholder="Search order #, name, phone, or tracking..."
          className="flex-1 rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
        />
        <button
          type="submit"
          className="rounded-xl border border-neutral-300 bg-white px-4 py-2 text-xs font-semibold text-neutral-700 hover:bg-neutral-50"
        >
          Search
        </button>
      </form>

      {orders.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-neutral-300 p-12 text-center text-neutral-500">
          No orders yet.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-neutral-200 bg-white shadow-lift">
          <table className="w-full text-sm">
            <thead className="border-b border-neutral-200 bg-neutral-50 text-left text-xs uppercase text-neutral-500">
              <tr>
                <th className="px-4 py-3">Order</th>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Payment</th>
                <th className="px-4 py-3">Items</th>
                <th className="px-4 py-3">Total</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {orders.map((order) => (
                <tr key={order.id} className="hover:bg-neutral-50/60">
                  <td className="px-4 py-3">
                    <Link
                      href={`/dashboard/stores/${storeId}/orders/${order.id}`}
                      prefetch={false}
                      className="font-mono text-xs font-semibold text-brand-700 hover:underline"
                    >
                      {order.orderNumber}
                    </Link>
                    <p className="text-[11px] text-neutral-400">
                      {order.source} · {order.createdAt.toLocaleDateString("en-IN")}
                    </p>
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-medium text-neutral-900">{order.customerName}</p>
                    <p className="text-xs text-neutral-500">{order.customerPhone}</p>
                  </td>
                  <td className="px-4 py-3 text-xs text-neutral-600">
                    <span className="font-semibold">{order.paymentMethod}</span>
                    <span className="block text-[11px] text-neutral-400">{order.paymentStatus}</span>
                  </td>
                  <td className="px-4 py-3">{order.items.reduce((sum, i) => sum + i.quantity, 0)}</td>
                  <td className="px-4 py-3 font-medium">{formatPaise(order.totalInPaise)}</td>
                  <td className="px-4 py-3">
                    <StatusBadge status={order.status} />
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex justify-end gap-3">
                      <Link
                        href={`/dashboard/stores/${storeId}/orders/${order.id}`}
                        prefetch={false}
                        className="text-xs font-semibold text-neutral-600 hover:underline"
                      >
                        Manage
                      </Link>
                      {order.status === "PAID" && canFulfill && (
                        <form action={updateOrderStatusAction.bind(null, storeId, order.id, "FULFILLED")}>
                          <button type="submit" className="text-xs font-semibold text-brand-700 hover:underline">
                            Mark fulfilled
                          </button>
                        </form>
                      )}
                      {order.status === "PAID" && canCancel && (
                        <form action={updateOrderStatusAction.bind(null, storeId, order.id, "CANCELLED")}>
                          <button type="submit" className="text-xs font-semibold text-neutral-900 hover:underline">
                            Cancel
                          </button>
                        </form>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-between text-xs text-neutral-600">
          <span>
            Page {page} of {totalPages}
          </span>
          <div className="flex gap-2">
            {page > 1 && (
              <Link
                href={`/dashboard/stores/${storeId}/orders?status=${activeStatus}&q=${encodeURIComponent(q)}&page=${page - 1}`}
                prefetch={false}
                className="rounded-lg border border-neutral-300 bg-white px-3 py-1.5 font-semibold hover:bg-neutral-50"
              >
                Previous
              </Link>
            )}
            {page < totalPages && (
              <Link
                href={`/dashboard/stores/${storeId}/orders?status=${activeStatus}&q=${encodeURIComponent(q)}&page=${page + 1}`}
                prefetch={false}
                className="rounded-lg border border-neutral-300 bg-white px-3 py-1.5 font-semibold hover:bg-neutral-50"
              >
                Next
              </Link>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
