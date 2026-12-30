import Link from "next/link";
import { notFound } from "next/navigation";
import { checkPagePermission } from "@/lib/dal";
import { hasStorePermission } from "@/lib/rbac";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { prisma } from "@/lib/db";
import { formatPaise } from "@/lib/money";
import { createOrderAccessToken } from "@/lib/order-access";
import { getStorefrontUrl } from "@/lib/storefront-url";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { isOnline } from "@/lib/payments/attempts";
import { refundablePayments } from "@/lib/payments/refunds";
import { OrderDetailControls } from "@/components/dashboard/order-detail-controls";

export default async function OrderDetailPage({
  params,
}: {
  params: Promise<{ storeId: string; orderId: string }>;
}) {
  const { storeId, orderId } = await params;
  const ctx = await checkPagePermission(storeId, "ORDERS_READ");
  if (!ctx.allowed) {
    return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="view order details" />;
  }

  const order = await prisma.order.findFirst({
    where: { id: orderId, storeId },
    include: {
      items: true,
      payments: { orderBy: { createdAt: "desc" } },
      refunds: { orderBy: { createdAt: "desc" } },
      events: { orderBy: { createdAt: "desc" } },
    },
  });
  if (!order) notFound();

  const canFulfill = hasStorePermission(ctx.role, "ORDERS_FULFILL");
  const canCancelRefund = hasStorePermission(ctx.role, "ORDERS_CANCEL_REFUND");

  const refundable = await refundablePayments(prisma, storeId, orderId);
  const largest = refundable.reduce((max, p) => Math.max(max, p.leftInPaise), 0);
  const needsRefund = refundable.some((p) => p.isSurplus) || (["CANCELLED", "FAILED"].includes(order.status) && refundable.length > 0);

  const customerOrderUrl = `${getStorefrontUrl(ctx.store.subdomain)}/order/${order.id}/access?t=${createOrderAccessToken(order)}`;

  const addr = (order.shippingAddress ?? {}) as { addressLine?: string; city?: string; pincode?: string };

  return (
    <div className="max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href={`/dashboard/stores/${storeId}/orders`} prefetch={false} className="text-xs font-semibold text-neutral-500 hover:underline">
            ← Back to orders
          </Link>
          <div className="mt-1 flex items-center gap-3">
            <h1 className="font-mono text-2xl font-extrabold text-neutral-900">{order.orderNumber}</h1>
            <StatusBadge status={order.status} />
          </div>
          <p className="mt-0.5 text-xs text-neutral-500">
            {order.source} · {order.paymentMethod} ({order.paymentStatus}) · Placed {order.createdAt.toLocaleString("en-IN")}
          </p>
        </div>
        <a
          href={`/api/stores/${storeId}/invoices/${order.id}/pdf`}
          target="_blank"
          rel="noreferrer"
          className="rounded-xl border border-neutral-300 bg-white px-3.5 py-2 text-xs font-semibold text-neutral-700 hover:bg-neutral-50"
        >
          Download GST Invoice (PDF)
        </a>
      </div>

      <details className="rounded-2xl border border-neutral-200 bg-white p-4 text-sm">
        <summary className="cursor-pointer font-semibold text-neutral-900">Private order link for the customer</summary>
        <p className="mt-2 text-xs text-neutral-600">
          Send this link only to the customer. It opens this one order and its invoice, and works for 90 days.
        </p>
        <input
          readOnly
          aria-label="Private order link"
          value={customerOrderUrl}
          className="mt-2 w-full rounded-lg border border-neutral-300 bg-neutral-50 px-3 py-2 font-mono text-xs"
        />
      </details>

      <div className="grid gap-5 md:grid-cols-2">
        <section className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-lift">
          <h2 className="mb-3 text-sm font-bold text-neutral-900">Customer &amp; shipping</h2>
          <p className="text-sm font-semibold text-neutral-900">{order.customerName}</p>
          <p className="text-xs text-neutral-600">{order.customerEmail}</p>
          <p className="text-xs text-neutral-600">{order.customerPhone}</p>
          <div className="mt-3 text-xs text-neutral-700">
            <p>{addr.addressLine}</p>
            <p>
              {addr.city} — {addr.pincode}
            </p>
          </div>
          {(order.courierName || order.trackingNumber) && (
            <div className="mt-3 rounded-lg bg-neutral-50 p-2.5 text-xs">
              <p className="font-semibold text-neutral-800">Tracking</p>
              <p className="text-neutral-600">
                {order.courierName || "Courier"}: <span className="font-mono">{order.trackingNumber || "—"}</span>
              </p>
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-lift">
          <h2 className="mb-3 text-sm font-bold text-neutral-900">Order summary</h2>
          <div className="space-y-1.5 text-sm">
            {order.items.map((item) => (
              <div key={item.id} className="flex justify-between">
                <span className="text-neutral-700">
                  {item.productNameSnapshot}
                  {item.variantLabelSnapshot ? ` (${item.variantLabelSnapshot})` : ""} × {item.quantity}
                </span>
                <span className="font-medium">{formatPaise(item.priceInPaiseSnapshot * item.quantity)}</span>
              </div>
            ))}
            <div className="border-t border-neutral-100 pt-2 text-xs text-neutral-600">
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span>{formatPaise(order.subtotalInPaise)}</span>
              </div>
              {order.discountInPaise > 0 && (
                <div className="flex justify-between text-neutral-900">
                  <span>Discount ({order.discountCode})</span>
                  <span>-{formatPaise(order.discountInPaise)}</span>
                </div>
              )}
              {order.shippingInPaise > 0 && (
                <div className="flex justify-between">
                  <span>Shipping</span>
                  <span>{formatPaise(order.shippingInPaise)}</span>
                </div>
              )}
              {order.codFeeInPaise > 0 && (
                <div className="flex justify-between">
                  <span>COD fee</span>
                  <span>{formatPaise(order.codFeeInPaise)}</span>
                </div>
              )}
            </div>
            <div className="flex justify-between border-t border-neutral-200 pt-2 font-bold">
              <span>Total</span>
              <span>{formatPaise(order.totalInPaise)}</span>
            </div>
          </div>
        </section>
      </div>

      {needsRefund && (
        <p role="status" className="rounded-2xl border-2 border-neutral-900 bg-white p-4 text-sm">
          <strong>Money has to go back.</strong> The customer paid, but this order is closed or was paid already. Use Refund below.
        </p>
      )}

      <OrderDetailControls
        storeId={storeId}
        orderId={order.id}
        currentStatus={order.status}
        courierName={order.courierName ?? ""}
        trackingNumber={order.trackingNumber ?? ""}
        canFulfill={canFulfill}
        canCancelRefund={canCancelRefund}
        maxRefundablePaise={largest}
        refundByGateway={refundable.some((p) => p.provider && isOnline(p.provider))}
        codOpen={order.paymentStatus === "COD_PENDING" && order.status !== "PENDING_PAYMENT"}
        waitsForPayment={order.status === "PENDING_PAYMENT" && isOnline(order.paymentMethod)}
      />

      {order.payments.length > 0 && (
        <section className="rounded-2xl border border-neutral-200 bg-white p-5">
          <h2 className="mb-3 text-sm font-bold text-neutral-900">Payments</h2>
          <ul className="space-y-2 text-xs">
            {order.payments.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-4 rounded-lg bg-neutral-50 px-3 py-2">
                <span>
                  <span className="font-semibold">{formatPaise(p.amountInPaise)}</span> {p.provider}{p.method && `, ${p.method}`}, {p.createdAt.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" })}
                  {p.isSurplus && <strong className="block">Arrived too late or twice: send it back</strong>}
                  {(p.providerPaymentId || p.failureMessage) && <span className="block text-neutral-600">{p.failureMessage ?? `Payment id ${p.providerPaymentId}`}</span>}
                </span>
                <StatusBadge status={p.status} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {order.refunds.length > 0 && (
        <section className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-lift">
          <h2 className="mb-3 text-sm font-bold text-neutral-900">Refunds</h2>
          <div className="space-y-2 text-xs">
            {order.refunds.map((r) => (
              <div key={r.id} className="flex items-center justify-between rounded-lg bg-neutral-50 px-3 py-2">
                <span>
                  <span className="font-semibold">{formatPaise(r.amountInPaise)}</span> — {r.reason || "Refund"} ({r.method === "MANUAL" ? `sent by you, reference ${r.manualReference}` : r.provider})
                  {r.failureMessage && <span className="block text-neutral-600">{r.failureMessage}</span>}
                </span>
                <StatusBadge status={r.status} />
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-lift">
        <h2 className="mb-3 text-sm font-bold text-neutral-900">Audit timeline</h2>
        {order.events.length === 0 ? (
          <p className="text-xs text-neutral-500">No events recorded yet.</p>
        ) : (
          <ol className="space-y-3">
            {order.events.map((evt) => (
              <li key={evt.id} className="flex items-start justify-between gap-3 border-l-2 border-brand-200 pl-3 text-xs">
                <div>
                  <p className="font-semibold text-neutral-900">{evt.type.replace(/_/g, " ")}</p>
                  <p className="text-neutral-600">{evt.message}</p>
                </div>
                <span className="shrink-0 text-[11px] text-neutral-400">
                  {evt.createdAt.toLocaleString("en-IN")}
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
