import Link from "next/link";
import { storefrontPath } from "@/lib/storefront-url";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { getStoreByParam } from "@/lib/store-resolution";
import { PRIVATE_PAGE } from "@/lib/storefront-seo";
import { canAccessOrder } from "@/lib/order-access";
import { getAuthenticatedShopper } from "@/lib/shopper-auth";
import { loadAftercare } from "@/lib/orders/aftercare";
import { loadTracking } from "@/lib/orders/tracking";
import { OrderAftercare } from "@/components/storefront/order-aftercare";
import { OrderMoney } from "@/components/storefront/order-money";
import { OrderProgress } from "@/components/storefront/order-progress";
import { OrderPhoto } from "@/components/storefront/order-photo";
import { OrderTotals } from "@/components/storefront/order-totals";
import { formatPaise } from "@/lib/money";
import { receivingText } from "@/lib/ordering/hours";
import { placeOf } from "@/lib/ordering/pickup";
import { ClearCartOnPaid } from "@/components/storefront/clear-cart-on-paid";
import { PaymentStep, type PaymentStepProps } from "@/components/storefront/payment-step";
import { getStoreCheckoutPaymentOptions } from "@/lib/payments/integrations";
import { codOffer } from "@/lib/payments/switch-to-cod";
import { OrderStatusPoller } from "@/components/storefront/order-status-poller";

const STATUS_COPY: Record<string, { icon: string; title: string; detail: string }> = {
  PENDING_PAYMENT: { icon: "…", title: "Finish your payment", detail: "" },
  PAID: { icon: "✓", title: "Order confirmed!", detail: "Payment received. We'll get it ready soon." },
  CONFIRMED: { icon: "✓", title: "Order confirmed!", detail: "Your order is confirmed and being prepared." },
  READY_TO_SHIP: { icon: "📦", title: "Ready to ship", detail: "Your order is packed and awaiting pickup." },
  SHIPPED: { icon: "🚚", title: "Order shipped!", detail: "Your order is on its way." },
  DELIVERED: { icon: "✓", title: "Order delivered!", detail: "Your order has been delivered." },
  RETURN_REQUESTED: { icon: "↩", title: "Return requested", detail: "Your return request is being reviewed." },
  RETURNED: { icon: "↩", title: "Order returned", detail: "Your return has been received." },
  CANCELLED: { icon: "✕", title: "Order cancelled", detail: "This order was cancelled." },
  FAILED: { icon: "✕", title: "Order not paid", detail: "This order has expired. You have not been charged, or your money will be sent back." },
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
    include: { items: true, payments: { orderBy: { createdAt: "desc" } }, invoice: { select: { id: true } }, creditNotes: { orderBy: { issuedAt: "asc" } }, refunds: { orderBy: { createdAt: "asc" } }, returnRequests: { orderBy: { requestedAt: "asc" } }, problemReports: { orderBy: { createdAt: "asc" } } },
  });
  // An order id is not a secret: only its owner or a browser with access may open it (AC-CUS-02).
  if (!order || !(await canAccessOrder(order))) notFound();

  const shopper = await getAuthenticatedShopper(store.id);
  const latest = order.payments[0] ?? null;
  const isCod = order.paymentMethod === "COD";
  const isGood = ["PAID", "CONFIRMED", "READY_TO_SHIP", "SHIPPED", "DELIVERED"].includes(order.status);
  const waiting = order.status === "PENDING_PAYMENT";
  const copy = isCod && order.status === "CONFIRMED" ? { icon: "✓", title: "Order placed (Cash on Delivery)", detail: order.fulfilmentType === "PICKUP" ? "Pay when you collect your order." : "Pay cash when your order is delivered." } : (STATUS_COPY[order.status] ?? STATUS_COPY.PENDING_PAYMENT);
  const [aftercare, tracking] = await Promise.all([loadAftercare(store, subdomain, order.id), loadTracking(store.id, order.id)]);
  const surplus = order.payments.some((p) => p.isSurplus);

  const received = receivingText(order);
  const place = order.fulfilmentType === "PICKUP" ? placeOf(await prisma.storeProfile.findUnique({ where: { storeId: store.id }, select: { registeredAddress: true, stateName: true } })) : null;

  let step: PaymentStepProps | null = null;
  if (waiting) {
    const [hold, options, cod, gateway] = await Promise.all([
      prisma.stockReservation.aggregate({ _max: { expiresAt: true }, where: { orderId: order.id, storeId: store.id, status: "ACTIVE" } }),
      getStoreCheckoutPaymentOptions(store.id, order.subtotalInPaise - order.discountInPaise),
      codOffer(store, order),
      prisma.merchantIntegration.findUnique({ where: { storeId_provider: { storeId: store.id, provider: "RAZORPAY" } }, select: { publicConfig: true } }),
    ]);
    const keyId = (gateway?.publicConfig as { keyId?: string } | null)?.keyId;
    const usable = latest?.provider === "RAZORPAY" && latest.providerOrderId && latest.status !== "FAILED" && keyId;
    step = {
      param: subdomain, orderId: order.id, storeName: store.name, amountInPaise: order.totalInPaise, holdUntil: hold._max.expiresAt?.toISOString() ?? null,
      state: payment === "not-started" || !latest?.providerOrderId ? "not-started" : latest.status === "FAILED" ? "failed" : usable ? "open" : "waiting",
      razorpay: usable ? { keyId, orderId: latest.providerOrderId!, prefill: { name: order.customerName, email: order.customerEmail, contact: order.customerPhone } } : null,
      openNow: payment === "open", methods: options.filter((o) => o.provider !== "COD").map(({ provider, label, description }) => ({ provider, label, description })), cod: cod && { feeInPaise: cod.feeInPaise, totalInPaise: cod.totalInPaise },
    };
  }

  return (
    <div className="mx-auto max-w-lg text-center">
      <ClearCartOnPaid subdomainParam={subdomain} isPaid={isGood} />
      <OrderStatusPoller orderId={order.id} status={order.status} paymentStatus={order.paymentStatus} />
      <div
        className="mx-auto flex h-14 w-14 items-center justify-center rounded-full text-2xl"
        style={{ background: isGood ? "var(--store-primary)" : "#9ca3af", color: "white" }}
      >
        {copy.icon}
      </div>
      <h1 className="mt-4 text-2xl font-semibold">{copy.title}</h1>
      <p className="mt-2 flex items-center justify-center gap-2 ">
        Order <span className="font-mono">{order.orderNumber}</span>
        <strong className="font-medium">{tracking.status}</strong>
      </p>
      {!waiting && <p className="mt-1 text-sm">{copy.detail}</p>}
      {received && isGood && <p className="mt-3 text-sm font-medium">{received}{place && `, at ${place.addressLine}, ${place.city} ${place.pincode}`}</p>}
      {surplus && !isGood && <p role="status" className="mt-2 text-sm font-medium">Your payment arrived after this order was closed. {store.name} will send it back.</p>}
      {step && <div className="mt-6 border border-current/20 p-5 text-left"><PaymentStep key={`${latest?.id}-${latest?.status}`} {...step} /></div>}
      {order.status === "FAILED" && <p className="mt-4"><Link href={storefrontPath(subdomain, "/cart")} className="text-sm font-medium underline underline-offset-4">Back to your bag</Link></p>}

      <div className="mt-8 space-y-2 rounded-lg border border-current/10 p-4 text-left">
        {order.items.map((item) => (
          <div key={item.id} className="flex items-center gap-4 text-sm">
            <OrderPhoto url={item.imageUrlSnapshot} />
            <span className="min-w-0 flex-1">
              {item.productNameSnapshot}
              {item.variantLabelSnapshot ? ` (${item.variantLabelSnapshot})` : ""} × {item.quantity}
              {item.note && <span className="block italic opacity-80">“{item.note}”</span>}
            </span>
            <span>{formatPaise(item.priceInPaiseSnapshot * item.quantity)}</span>
          </div>
        ))}
        <div className="border-t border-current/15 pt-3">
          <OrderTotals amounts={{ itemsInPaise: order.subtotalInPaise, discountInPaise: order.discountInPaise, shippingInPaise: order.shippingInPaise, codFeeInPaise: order.codFeeInPaise, totalInPaise: order.totalInPaise }} discountName={order.discountCode} taxInPaise={order.taxInPaise} />
        </div>
      </div>

      <div className="mt-8 space-y-8">
        <OrderMoney order={order} invoiceHref={storefrontPath(subdomain, `/order/${order.id}/invoice.pdf`)} />
        {!waiting && <OrderProgress view={tracking} shipped={["CANCELLED", "FAILED"].includes(order.status)} />}
        <OrderAftercare {...aftercare} />
      </div>

      {!shopper && isGood && (
        <p className="mt-8 text-sm">
          <Link href={storefrontPath(subdomain, "/account/register?returnTo=/account/orders")} className="font-medium underline underline-offset-4">Create an account</Link>{" "}
          with {order.customerEmail} to follow this order and check out faster next time.
        </p>
      )}
      <div className="mt-8 flex flex-wrap items-center justify-center gap-4">
        <Link href={storefrontPath(subdomain)} className="text-sm font-medium underline">
          Continue shopping
        </Link>
      </div>
    </div>
  );
}
