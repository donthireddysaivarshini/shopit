import Link from "next/link";
import { notFound } from "next/navigation";
import { checkPagePermission } from "@/lib/dal";
import { hasStorePermission } from "@/lib/rbac";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { prisma } from "@/lib/db";
import { formatPaise } from "@/lib/money";
import { receivingText } from "@/lib/ordering/hours";
import { createOrderAccessToken } from "@/lib/order-access";
import { getStorefrontUrl } from "@/lib/storefront-url";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { isOnline } from "@/lib/payments/attempts";
import { refundablePayments } from "@/lib/payments/refunds";
import { refundableLines } from "@/lib/gst/invoices";
import { EWAY_FROM_PAISE, suggestParcel } from "@/lib/shipping/parcel";
import { TRACKED_PROVIDERS } from "@/lib/shipping/tracking";
import { DELIVERY_WORDS, isLiveShipment, merchantNextStep, merchantStatus, orderPath, pathTimes, PAYMENT_WORDS, piecesSent } from "@/lib/orders/states";
import { OrderMessages, OrderPath } from "@/components/dashboard/order-overview";
import { PROBLEM_KINDS, type ProblemKind } from "@/lib/orders/problems";
import { statusControl } from "@/lib/orders/status-control";
import { thumbnailUrl } from "@/lib/image-sizes";
import { OrderDetailControls, type OrderControlsProps } from "@/components/dashboard/order-detail-controls";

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
      items: { orderBy: { id: "asc" }, include: { product: { select: { weightGrams: true, dimensionsCm: true } } } },
      shipments: { include: { items: true }, orderBy: { createdAt: "asc" } },
      returnRequests: { orderBy: { createdAt: "desc" } },
      problemReports: { orderBy: { createdAt: "desc" } },
      invoice: { select: { invoiceNumber: true, totalInPaise: true } },
      creditNotes: { orderBy: { issuedAt: "asc" } },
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
  const addr = (order.shippingAddress ?? {}) as Record<string, string | null | undefined>;
  const [lines, actors, earlier, messages] = await Promise.all([
    refundableLines(prisma, storeId, orderId),
    prisma.user.findMany({ where: { id: { in: order.events.flatMap((e) => e.actorUserId ?? []) } }, select: { id: true, name: true, email: true } }),
    order.customerId ? prisma.order.count({ where: { storeId, customerId: order.customerId } }) : 1,
    prisma.notificationLog.findMany({ where: { storeId, orderId, audience: "CUSTOMER" }, orderBy: { createdAt: "asc" }, select: { id: true, eventType: true, channel: true, recipient: true, status: true, provider: true, errorMessage: true, createdAt: true, sentAt: true } }),
  ]);
  const itemName = (i: { productNameSnapshot: string; variantLabelSnapshot: string | null }) => (i.variantLabelSnapshot ? `${i.productNameSnapshot} (${i.variantLabelSnapshot})` : i.productNameSnapshot);
  const live = order.shipments.filter(isLiveShipment);
  const allBack = live.length > 0 && live.every((s) => ["RTO_DELIVERED", "LOST"].includes(s.status));
  const open = !["CANCELLED", "FAILED", "PENDING_PAYMENT"].includes(order.status);
  const isPaid = refundable.some((p) => !p.isSurplus);
  const who = (e: { actorType: string; actorUserId: string | null }) => {
    const user = actors.find((a) => a.id === e.actorUserId);
    return user ? user.name || user.email : { CUSTOMER: "Customer", WEBHOOK: "Payment or courier service", STAFF: "Team" }[e.actorType] ?? "Shopit";
  };

  const controls: Omit<OrderControlsProps, "part"> = {
    storeId,
    orderId: order.id,
    canFulfill,
    canCancelRefund,
    can: {
      confirm: order.status === "PAID" || (order.status === "PENDING_PAYMENT" && order.paymentMethod === "COD"),
      ship: ["CONFIRMED", "READY_TO_SHIP", "SHIPPED"].includes(order.status),
      cancel: ["PENDING_PAYMENT", "PAID", "CONFIRMED", "READY_TO_SHIP"].includes(order.status) || (order.status === "SHIPPED" && allBack),
      edit: ["PENDING_PAYMENT", "PAID", "CONFIRMED"].includes(order.status) && live.length === 0,
      invoice: open && !order.invoice && order.totalInPaise > 0 && (isPaid || live.length > 0),
    },
    toPack: order.items.map((i) => ({ orderItemId: i.id, name: itemName(i), quantity: i.quantity - piecesSent(order, i.id) })).filter((i) => i.quantity > 0),
    oneParcel: order.paymentStatus === "COD_PENDING",
    parcelSize: suggestParcel(order.items.map((i) => ({ quantity: i.quantity - piecesSent(order, i.id), weightGrams: i.product?.weightGrams ?? null, dimensionsCm: i.product?.dimensionsCm })).filter((i) => i.quantity > 0)),
    needsEwayBill: order.totalInPaise >= EWAY_FROM_PAISE,
    parcels: order.shipments.filter((s) => s.status !== "CANCELLED").map((s) => ({
      id: s.id, name: `${s.direction === "REVERSE" ? "Return with " : ""}${[s.courierName, s.awbNumber].filter(Boolean).join(" ")}`, status: s.status, trackingUrl: s.trackingUrl, tracked: TRACKED_PROVIDERS.includes(s.provider), cash: s.codAmountInPaise > 0 && order.paymentStatus === "COD_PENDING" ? formatPaise(s.codAmountInPaise) : null,
      own: s.provider === "SELF_SHIP" && s.direction === "FORWARD" ? { courierName: s.courierName, trackingNumber: s.awbNumber, trackingUrl: s.trackingUrl ?? "" } : null,
      labelUrl: s.labelUrl?.startsWith("https://") ? s.labelUrl : s.awbNumber ? `/api/stores/${storeId}/shipments/label?awb=${encodeURIComponent(s.awbNumber)}` : null,
      items: s.items.map((p) => `${p.quantity} × ${itemName(order.items.find((i) => i.id === p.orderItemId)!)}`).join(", "),
        })),
    refund: { maxInPaise: largest, byGateway: refundable.some((p) => p.provider && isOnline(p.provider)), lines: refundable.some((p) => p.isSurplus) ? [] : lines.map((l) => ({ orderItemId: l.orderItemId, quantity: l.quantity, netInPaise: l.netInPaise, refundedInPaise: l.refundedInPaise, name: l.description })) },
    control: statusControl(order, ctx.role),
    next: merchantNextStep(order, { moneyToReturn: needsRefund, courierReports: live.length > 0 && live.every((s) => TRACKED_PROVIDERS.includes(s.provider)) }),
    pickup: order.fulfilmentType === "PICKUP",
    openPayment: !open || isPaid ? null : order.paymentStatus === "COD_PENDING" ? "COD" : order.paymentMethod === "MANUAL" && order.paymentStatus === "UNPAID" ? "MANUAL" : null,
    paid: isPaid,
    contact: { customerName: order.customerName, customerEmail: order.customerEmail, customerPhone: order.customerPhone, addressLine: addr.addressLine ?? "", addressLine2: addr.addressLine2 ?? "", landmark: addr.landmark ?? "", city: addr.city ?? "", state: addr.state ?? "", pincode: addr.pincode ?? "" },
  };

  return (
    <div className="max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href={`/dashboard/stores/${storeId}/orders`} prefetch={false} className="text-xs font-semibold text-neutral-500 hover:underline">
            ← Back to orders
          </Link>
          <div className="mt-1 flex items-center gap-3">
            <h1 className="font-mono text-2xl font-extrabold text-neutral-900">{order.orderNumber}</h1>
            <StatusBadge status={order.status} label={merchantStatus(order)} />
          </div>
          <p className="mt-0.5 text-xs text-neutral-500">
            {order.placedAt.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" })}, {order.paymentMethod === "COD" ? "cash on delivery" : order.paymentMethod === "MOCK" ? "practice payment, no real money" : order.paymentMethod.toLowerCase()}, {order.source.toLowerCase()}
          </p>
        </div>
        <a href={`/dashboard/stores/${storeId}/orders/packing-slips?ids=${order.id}`} target="_blank" rel="noreferrer" className="rounded-lg border border-neutral-300 bg-white px-3.5 py-2 text-sm font-semibold hover:bg-neutral-50">Print packing slip</a>
      </div>

      <OrderPath {...orderPath(order)} stopped={merchantStatus(order)} reason={order.cancelReason} payment={PAYMENT_WORDS[order.paymentStatus] ?? order.paymentStatus} delivery={DELIVERY_WORDS[order.fulfillmentStatus] ?? order.fulfillmentStatus}
        times={pathTimes(order, order.events)} />

      <OrderDetailControls key={`now-${merchantStatus(order)}-${order.shipments.length}-${largest}`} part="now" {...controls} />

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
            {[addr.addressLine, addr.addressLine2, addr.landmark, `${addr.city ?? ""} ${addr.pincode ?? ""}`, addr.state].filter(Boolean).map((line, i) => <p key={i}>{line}</p>)}
          </div>
          <p className="mt-3 text-xs text-neutral-600">{earlier === 1 ? "First order of this customer" : `${earlier} orders in total`}</p>
          {order.customerNote && <p className="mt-3 text-sm">Note from the customer: {order.customerNote}</p>}
          {receivingText(order) && <p className="mt-3 text-sm font-semibold">{receivingText(order)}</p>}
          {order.notes && <p className="mt-3 text-sm">Your note: {order.notes}</p>}
        </section>

        <section className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-lift">
          <h2 className="mb-3 text-sm font-bold text-neutral-900">Order summary</h2>
          <div className="space-y-1.5 text-sm">
            {order.items.map((item) => (
              <div key={item.id} className="flex items-start justify-between gap-3 py-1">
                {item.imageUrlSnapshot ? (
                  // eslint-disable-next-line @next/next/no-img-element -- store photos come from any configured CDN host
                  <img src={thumbnailUrl(item.imageUrlSnapshot)} alt="" className="h-16 w-14 rounded object-cover" />
                ) : <span aria-hidden className="h-16 w-14 rounded bg-neutral-100" />}
                <span className="flex-1 text-neutral-700">
                  {itemName(item)} × {item.quantity}
                  {item.note && <span className="block text-sm italic">“{item.note}”</span>}
                  <span className="block text-xs text-neutral-600">{[item.skuSnapshot && `SKU ${item.skuSnapshot}`, item.fulfilledQuantity > 0 && `${item.fulfilledQuantity} packed`, item.returnedQuantity > 0 && `${item.returnedQuantity} returned`].filter(Boolean).join(", ")}</span>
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
                  <span>Discount{order.discountCode && ` (${order.discountCode})`}</span>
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
            {(order.taxInPaise ?? 0) > 0 && <p className="text-xs text-neutral-600">Includes {formatPaise(order.taxInPaise!)} GST</p>}
          </div>
        </section>
      </div>

      <OrderDetailControls key={`more-${merchantStatus(order)}-${order.shipments.length}-${largest}`} part="more" {...controls} />

      {(order.invoice || order.creditNotes.length > 0) && (
        <section className="rounded-xl border border-neutral-200 bg-white p-5 text-sm">
          <h2 className="mb-3 font-bold">Documents</h2>
          <ul className="flex flex-wrap gap-x-6 gap-y-2">
            {order.invoice && <li><a href={`/api/stores/${storeId}/invoices/${order.id}/pdf`} className="underline">Invoice {order.invoice.invoiceNumber}</a></li>}
            {order.creditNotes.map((n) => <li key={n.id}><a href={`/api/stores/${storeId}/credit-notes/${n.id}/pdf`} className="underline">Credit note {n.creditNoteNumber}</a>, {formatPaise(n.totalInPaise)}</li>)}
          </ul>
        </section>
      )}

      {order.problemReports.length > 0 && <p className="text-sm">Reported: {order.problemReports.map((r) => `${PROBLEM_KINDS[r.kind as ProblemKind]?.toLowerCase() ?? r.kind} (${r.status.toLowerCase()})`).join(", ")}. <Link href={`/dashboard/stores/${storeId}/returns`} className="underline">Open reports</Link></p>}

      {order.returnRequests.length > 0 && <p className="text-sm">Returns: {order.returnRequests.map((r) => r.status.toLowerCase().replace(/_/g, " ")).join(", ")}. <Link href={`/dashboard/stores/${storeId}/returns`} className="underline">Open returns</Link></p>}


      {order.payments.length > 0 && (
        <section className="rounded-2xl border border-neutral-200 bg-white p-5">
          <h2 className="mb-3 text-sm font-bold text-neutral-900">Payments</h2>
          <ul className="space-y-2 text-xs">
            {order.payments.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-4 rounded-lg bg-neutral-50 px-3 py-2">
                <span>
                  <span className="font-semibold">{formatPaise(p.amountInPaise)}</span> {p.provider === "MOCK" ? "practice payment, no real money" : p.provider}{p.method && `, ${p.method}`}, {p.createdAt.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" })}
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

      <OrderMessages messages={messages} />

      <section className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-lift">
        <h2 className="mb-3 text-sm font-bold text-neutral-900">History: who changed what</h2>
        {order.events.length === 0 ? (
          <p className="text-xs text-neutral-500">No events recorded yet.</p>
        ) : (
          <ol className="space-y-3">
            {order.events.map((evt) => (
              <li key={evt.id} className="flex items-start justify-between gap-3 border-l-2 border-brand-200 pl-3 text-xs">
                <div>
                  <p className="text-sm text-neutral-900">{evt.message}</p>
                  <p className="text-neutral-600">{who(evt)}{evt.type === "NOTE_ADDED" && (evt.isCustomerVisible ? ", note for the customer" : ", note for the team")}</p>
                </div>
                <span className="shrink-0 text-xs text-neutral-600">
                  {evt.createdAt.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" })}
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
