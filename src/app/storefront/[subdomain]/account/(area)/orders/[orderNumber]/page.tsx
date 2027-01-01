import Link from "next/link";
import { notFound } from "next/navigation";
import { accountLink } from "@/components/storefront/account-styles";
import { OrderAftercare } from "@/components/storefront/order-aftercare";
import { OrderMoney } from "@/components/storefront/order-money";
import { OrderPhoto } from "@/components/storefront/order-photo";
import { OrderProgress } from "@/components/storefront/order-progress";
import { OrderTotals } from "@/components/storefront/order-totals";
import { WriteReviewLink } from "@/components/storefront/write-review-link";
import { requireShopper } from "@/lib/customers/guard";
import { prisma } from "@/lib/db";
import { formatPaise } from "@/lib/money";
import { loadAftercare } from "@/lib/orders/aftercare";
import { loadTracking } from "@/lib/orders/tracking";
import { reviewsAreOn } from "@/lib/review-service";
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
    include: { items: { include: { review: { select: { status: true } }, shipmentItems: { where: { shipment: { status: "DELIVERED", direction: "FORWARD" } }, select: { orderItemId: true }, take: 1 }, product: { select: { slug: true, status: true, deletedAt: true } } } }, invoice: { select: { id: true } }, creditNotes: { orderBy: { issuedAt: "asc" } }, refunds: { orderBy: { createdAt: "asc" } }, returnRequests: { orderBy: { requestedAt: "asc" } }, problemReports: { orderBy: { createdAt: "asc" } } },
  });
  if (!order) notFound();
  const to = (path: string) => storefrontPath(subdomain, path);
  const address = order.shippingAddress as Record<string, string | undefined>;
  const [aftercare, tracking, reviews] = await Promise.all([loadAftercare(store, subdomain, order.id), loadTracking(store.id, order.id), reviewsAreOn(store.id)]);
  return (
    <div className="space-y-8 text-sm">
      <div>
        <Link href={to("/account/orders")} className={accountLink}>All orders</Link>
        <h1 className="text-2xl font-semibold">Order {order.orderNumber}</h1>
        <p className="mt-1">{time(order.createdAt)}, <strong>{tracking.status}</strong></p>
      </div>
      <ul className="divide-y divide-current/15 border-y border-current/15">
        {order.items.map((item) => (
          <li key={item.id} className="flex gap-4 py-4">
            <OrderPhoto url={item.imageUrlSnapshot} />
            <span className="min-w-0 flex-1">
              {item.product?.status === "ACTIVE" && !item.product.deletedAt ? <Link href={to(`/products/${item.product.slug}`)} className="underline underline-offset-4">{item.productNameSnapshot}</Link> : item.productNameSnapshot}
              <span className="block opacity-75">{item.variantLabelSnapshot && `${item.variantLabelSnapshot}, `}{item.quantity} × {formatPaise(item.priceInPaiseSnapshot)}</span>
              {reviews && item.review && <span className="mt-1 block">{item.review.status === "PENDING" ? "Your review: Awaiting approval" : item.review.status === "APPROVED" ? "You reviewed this item" : "Your review was not published"}</span>}
              {reviews && !item.review && item.shipmentItems.length > 0 && item.product && !item.product.deletedAt && <span className="block"><WriteReviewLink param={subdomain} slug={item.product.slug} orderItemId={item.id} /></span>}
            </span>
            <span>{formatPaise(item.priceInPaiseSnapshot * item.quantity)}</span>
          </li>
        ))}
      </ul>
      <div className="ml-auto max-w-xs">
        <OrderTotals amounts={{ itemsInPaise: order.subtotalInPaise, discountInPaise: order.discountInPaise, shippingInPaise: order.shippingInPaise, codFeeInPaise: order.codFeeInPaise, totalInPaise: order.totalInPaise }} discountName={order.discountCode} taxInPaise={order.taxInPaise} />
      </div>
      <OrderMoney order={order} invoiceHref={to(`/order/${order.id}/invoice.pdf`)} />
      {order.status === "PENDING_PAYMENT" && <p><Link href={to(`/order/${order.id}/confirmation`)} className={accountLink}>Finish the payment</Link></p>}
      <OrderProgress view={tracking} shipped={["CANCELLED", "FAILED"].includes(order.status)} />
      <section>
        <h2 className="mb-2 font-semibold">Delivery to</h2>
        <address className="not-italic leading-relaxed">{[address.recipientName ?? order.customerName, address.addressLine, address.addressLine2, address.landmark, `${address.city ?? ""} ${address.pincode ?? ""}`, address.state, order.customerPhone].filter(Boolean).map((line, i) => <span key={i} className="block">{line}</span>)}</address>
      </section>
      <OrderAftercare {...aftercare} />
      <p>Need to change something? <Link href={to("/contact")} className={accountLink}>Contact us</Link></p>
    </div>
  );
}
