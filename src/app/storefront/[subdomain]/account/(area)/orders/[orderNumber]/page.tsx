import Link from "next/link";
import { notFound } from "next/navigation";
import { orderWords, ORDER_WORDS } from "@/components/storefront/account-orders";
import { accountLink } from "@/components/storefront/account-styles";
import { OrderPhoto } from "@/components/storefront/order-photo";
import { OrderTotals } from "@/components/storefront/order-totals";
import { requireShopper } from "@/lib/customers/guard";
import { prisma } from "@/lib/db";
import { formatPaise } from "@/lib/money";
import { isInvoiceAvailable } from "@/lib/order-access";
import { PRIVATE_PAGE } from "@/lib/storefront-seo";
import { storefrontPath } from "@/lib/storefront-url";

export const metadata = { ...PRIVATE_PAGE, title: "Order" };

const time = (d: Date) => d.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });

export default async function OrderPage({ params }: { params: Promise<{ subdomain: string; orderNumber: string }> }) {
  const { subdomain, orderNumber } = await params;
  const { store, shopper } = await requireShopper(subdomain, `/account/orders/${orderNumber}`);
  // Only an order of this customer in this store; anybody else's does not exist here.
  const order = await prisma.order.findFirst({
    where: { orderNumber, storeId: store.id, customerId: shopper.id },
    include: { items: { include: { product: { select: { slug: true, status: true, deletedAt: true } } } }, events: { where: { toStatus: { not: null } }, orderBy: { createdAt: "asc" } }, shipments: { where: { status: { not: "CANCELLED" } }, orderBy: { createdAt: "desc" } } },
  });
  if (!order) notFound();
  const to = (path: string) => storefrontPath(subdomain, path);
  const address = order.shippingAddress as Record<string, string | undefined>;
  const steps = order.events.filter((e, i, all) => ORDER_WORDS[e.toStatus!] && e.toStatus !== all[i - 1]?.toStatus);
  return (
    <div className="space-y-8 text-sm">
      <div>
        <Link href={to("/account/orders")} className={accountLink}>All orders</Link>
        <h1 className="text-2xl font-semibold">Order {order.orderNumber}</h1>
        <p className="mt-1">{time(order.createdAt)}, <strong>{orderWords(order)}</strong></p>
      </div>
      <ul className="divide-y divide-current/15 border-y border-current/15">
        {order.items.map((item) => (
          <li key={item.id} className="flex gap-4 py-4">
            <OrderPhoto url={item.imageUrlSnapshot} />
            <span className="min-w-0 flex-1">
              {item.product?.status === "ACTIVE" && !item.product.deletedAt ? <Link href={to(`/products/${item.product.slug}`)} className="underline underline-offset-4">{item.productNameSnapshot}</Link> : item.productNameSnapshot}
              <span className="block opacity-75">{item.variantLabelSnapshot && `${item.variantLabelSnapshot}, `}{item.quantity} × {formatPaise(item.priceInPaiseSnapshot)}</span>
            </span>
            <span>{formatPaise(item.priceInPaiseSnapshot * item.quantity)}</span>
          </li>
        ))}
      </ul>
      <div className="ml-auto max-w-xs">
        <OrderTotals amounts={{ itemsInPaise: order.subtotalInPaise, discountInPaise: order.discountInPaise, shippingInPaise: order.shippingInPaise, codFeeInPaise: order.codFeeInPaise, totalInPaise: order.totalInPaise }} discountName={order.discountCode} taxInPaise={order.taxInPaise} />
      </div>
      <div className="grid gap-8 sm:grid-cols-2">
        <section>
          <h2 className="mb-2 font-semibold">Delivery to</h2>
          <address className="not-italic leading-relaxed">{order.customerName}<br />{address.addressLine}<br />{address.city} {address.pincode}{address.state && `, ${address.state}`}<br />{order.customerPhone}</address>
          {order.shipments.map((s) => <p key={s.id} className="mt-3">Sent with {s.courierName}, parcel number {s.awbNumber}</p>)}
        </section>
        {steps.length > 0 && (
          <section>
            <h2 className="mb-2 font-semibold">Progress</h2>
            <ol className="space-y-2">{steps.map((e) => <li key={e.id}>{ORDER_WORDS[e.toStatus!]}<span className="block opacity-75">{time(e.createdAt)}</span></li>)}</ol>
          </section>
        )}
      </div>
      <p className="flex flex-wrap gap-x-6">
        {isInvoiceAvailable(order) && <a href={to(`/order/${order.id}/invoice.pdf`)} className={accountLink}>Download invoice</a>}
        <Link href={to("/contact")} className={accountLink}>Ask about this order</Link>
      </p>
    </div>
  );
}
