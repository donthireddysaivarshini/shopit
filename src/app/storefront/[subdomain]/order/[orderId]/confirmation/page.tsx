import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { getStoreByParam } from "@/lib/store-resolution";
import { formatPaise } from "@/lib/money";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { ClearCartOnPaid } from "@/components/storefront/clear-cart-on-paid";

const STATUS_COPY: Record<string, { icon: string; title: string; detail: string }> = {
  PENDING_PAYMENT: { icon: "…", title: "Payment processing", detail: "We're confirming your payment — refresh in a moment." },
  PAID: { icon: "✓", title: "Order confirmed!", detail: "Payment received. We'll get it ready soon." },
  FULFILLED: { icon: "📦", title: "Order shipped!", detail: "Your order is on its way." },
  CANCELLED: { icon: "✕", title: "Order cancelled", detail: "This order was cancelled." },
  FAILED: { icon: "✕", title: "Payment failed", detail: "Something went wrong — please try checking out again." },
};

export default async function OrderConfirmationPage({
  params,
}: {
  params: Promise<{ subdomain: string; orderId: string }>;
}) {
  const { subdomain, orderId } = await params;
  const store = await getStoreByParam(subdomain);
  if (!store) notFound();

  const order = await prisma.order.findFirst({
    where: { id: orderId, storeId: store.id },
    include: { items: true },
  });
  if (!order) notFound();

  const copy = STATUS_COPY[order.status] ?? STATUS_COPY.PENDING_PAYMENT;
  const isGood = order.status === "PAID" || order.status === "FULFILLED";

  return (
    <div className="mx-auto max-w-lg text-center">
      <ClearCartOnPaid storeId={store.id} subdomainParam={subdomain} isPaid={isGood} />
      <div
        className="mx-auto flex h-14 w-14 items-center justify-center rounded-full text-2xl"
        style={{ background: isGood ? "var(--store-primary)" : "#9ca3af", color: "white" }}
      >
        {copy.icon}
      </div>
      <h1 className="mt-4 text-2xl font-semibold">{copy.title}</h1>
      <p className="mt-2 flex items-center justify-center gap-2 opacity-70">
        Order <span className="font-mono">{order.orderNumber}</span>
        <StatusBadge status={order.status} />
      </p>
      <p className="mt-1 text-sm opacity-70">{copy.detail}</p>

      <div className="mt-8 space-y-2 rounded-lg border border-current/10 p-4 text-left">
        {order.items.map((item) => (
          <div key={item.id} className="flex justify-between text-sm">
            <span>
              {item.productNameSnapshot}
              {item.variantLabelSnapshot ? ` (${item.variantLabelSnapshot})` : ""} × {item.quantity}
            </span>
            <span>{formatPaise(item.priceInPaiseSnapshot * item.quantity)}</span>
          </div>
        ))}
        <div className="flex justify-between border-t border-current/10 pt-2 text-sm">
          <span>Subtotal</span>
          <span>{formatPaise(order.subtotalInPaise)}</span>
        </div>
        {order.discountInPaise > 0 && (
          <div className="flex justify-between text-sm" style={{ color: "var(--store-primary)" }}>
            <span>Discount ({order.discountCode})</span>
            <span>-{formatPaise(order.discountInPaise)}</span>
          </div>
        )}
        <div className="flex justify-between border-t border-current/10 pt-2 text-sm font-semibold">
          <span>Total</span>
          <span>{formatPaise(order.totalInPaise)}</span>
        </div>
      </div>

      <Link href={`/storefront/${subdomain}`} className="mt-8 inline-block text-sm font-medium underline">
        Continue shopping
      </Link>
    </div>
  );
}
