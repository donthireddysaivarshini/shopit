import Link from "next/link";
import { storefrontPath } from "@/lib/storefront-url";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { getStoreByParam } from "@/lib/store-resolution";
import { PRIVATE_PAGE } from "@/lib/storefront-seo";
import { canAccessOrder, isInvoiceAvailable } from "@/lib/order-access";
import { getAuthenticatedShopper } from "@/lib/shopper-auth";
import { OrderPhoto } from "@/components/storefront/order-photo";
import { OrderTotals } from "@/components/storefront/order-totals";
import { formatPaise } from "@/lib/money";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { ClearCartOnPaid } from "@/components/storefront/clear-cart-on-paid";
import { OrderStatusPoller } from "@/components/storefront/order-status-poller";

const STATUS_COPY: Record<string, { icon: string; title: string; detail: string }> = {
  PENDING_PAYMENT: { icon: "…", title: "Payment processing", detail: "We're confirming your payment — refresh in a moment." },
  PAID: { icon: "✓", title: "Order confirmed!", detail: "Payment received. We'll get it ready soon." },
  CONFIRMED: { icon: "✓", title: "Order confirmed!", detail: "Your order is confirmed and being prepared." },
  READY_TO_SHIP: { icon: "📦", title: "Ready to ship", detail: "Your order is packed and awaiting pickup." },
  SHIPPED: { icon: "🚚", title: "Order shipped!", detail: "Your order is on its way." },
  FULFILLED: { icon: "📦", title: "Order shipped!", detail: "Your order is on its way." },
  DELIVERED: { icon: "✓", title: "Order delivered!", detail: "Your order has been delivered." },
  RETURN_REQUESTED: { icon: "↩", title: "Return requested", detail: "Your return request is being reviewed." },
  RETURNED: { icon: "↩", title: "Order returned", detail: "Your return has been received." },
  REFUNDED: { icon: "✓", title: "Order refunded", detail: "Your refund has been initiated." },
  CANCELLED: { icon: "✕", title: "Order cancelled", detail: "This order was cancelled." },
  FAILED: { icon: "✕", title: "Payment failed", detail: "Something went wrong — please try checking out again." },
};

export const metadata = { ...PRIVATE_PAGE, title: "Your order" };

export default async function OrderConfirmationPage({
  params,
  searchParams,
}: {
  params: Promise<{ subdomain: string; orderId: string }>;
  searchParams: Promise<{ payment?: string }>;
}) {
  const [{ subdomain, orderId }, { payment }] = await Promise.all([params, searchParams]);
  const store = await getStoreByParam(subdomain);
  if (!store) notFound();

  const order = await prisma.order.findFirst({
    where: { id: orderId, storeId: store.id },
    include: { items: true, payments: { orderBy: { createdAt: "desc" }, take: 1 } },
  });
  // An order id is not a secret: only its owner or a browser with access may open it (AC-CUS-02).
  if (!order || !(await canAccessOrder(order))) notFound();

  const shopper = await getAuthenticatedShopper(store.id);
  const latestPayment = order.payments[0] ?? null;
  const isCod = latestPayment?.provider === "COD";
  const copy =
    isCod && order.status === "PENDING_PAYMENT"
      ? {
          icon: "✓",
          title: "Order placed (Cash on Delivery)",
          detail: "Pay cash when your order is delivered.",
        }
      : STATUS_COPY[order.status] ?? STATUS_COPY.PENDING_PAYMENT;
  const isGood =
    order.status === "PAID" ||
    order.status === "CONFIRMED" ||
    order.status === "READY_TO_SHIP" ||
    order.status === "SHIPPED" ||
    order.status === "FULFILLED" ||
    order.status === "DELIVERED" ||
    (isCod && order.status === "PENDING_PAYMENT");

  const waiting = order.status === "PENDING_PAYMENT" && !isCod;
  const hold = waiting ? await prisma.stockReservation.findFirst({ where: { orderId: order.id, storeId: store.id, status: "ACTIVE", expiresAt: { gt: new Date() } }, select: { expiresAt: true } }) : null;

  return (
    <div className="mx-auto max-w-lg text-center">
      <ClearCartOnPaid subdomainParam={subdomain} isPaid={isGood} />
      <OrderStatusPoller
        orderId={order.id}
        initialStatus={order.status}
        isCod={isCod}
      />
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
      <p className="mt-1 text-sm opacity-70">{waiting && payment === "not-started" ? "The payment page could not be opened, and nothing was charged. Please contact the store to finish this order." : copy.detail}</p>
      {hold && <p className="mt-1 text-sm">Your items are held until {hold.expiresAt.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })}.</p>}

      <div className="mt-8 space-y-2 rounded-lg border border-current/10 p-4 text-left">
        {order.items.map((item) => (
          <div key={item.id} className="flex items-center gap-4 text-sm">
            <OrderPhoto url={item.imageUrlSnapshot} />
            <span className="min-w-0 flex-1">
              {item.productNameSnapshot}
              {item.variantLabelSnapshot ? ` (${item.variantLabelSnapshot})` : ""} × {item.quantity}
            </span>
            <span>{formatPaise(item.priceInPaiseSnapshot * item.quantity)}</span>
          </div>
        ))}
        <div className="border-t border-current/15 pt-3">
          <OrderTotals amounts={{ itemsInPaise: order.subtotalInPaise, discountInPaise: order.discountInPaise, shippingInPaise: order.shippingInPaise, codFeeInPaise: order.codFeeInPaise, totalInPaise: order.totalInPaise }} discountName={order.discountCode} taxInPaise={order.taxInPaise} />
        </div>
      </div>

      {!shopper && isGood && (
        <p className="mt-8 text-sm">
          <Link href={storefrontPath(subdomain, "/account/register?returnTo=/account/orders")} className="font-medium underline underline-offset-4">Create an account</Link>{" "}
          with {order.customerEmail} to follow this order and check out faster next time.
        </p>
      )}
      <div className="mt-8 flex flex-wrap items-center justify-center gap-4">
        {isInvoiceAvailable(order) && (
          <a
            href={storefrontPath(subdomain, `/order/${order.id}/invoice.pdf`)}
            target="_blank"
            rel="noreferrer"
            className="rounded-xl border border-current/20 px-4 py-2 text-sm font-medium hover:border-current/40"
          >
            Download GST Invoice (PDF)
          </a>
        )}
        <Link href={storefrontPath(subdomain)} className="text-sm font-medium underline">
          Continue shopping
        </Link>
      </div>
    </div>
  );
}
