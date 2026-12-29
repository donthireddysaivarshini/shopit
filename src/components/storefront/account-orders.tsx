import Link from "next/link";
import { prisma } from "@/lib/db";
import { OrderPhoto } from "@/components/storefront/order-photo";
import { formatPaise } from "@/lib/money";
import { storefrontPath } from "@/lib/storefront-url";

/** Words a shopper understands for each state of an order. */
export const ORDER_WORDS: Record<string, string> = {
  PENDING_PAYMENT: "Waiting for payment", PAID: "Paid", CONFIRMED: "Confirmed", READY_TO_SHIP: "Packed", SHIPPED: "On its way", FULFILLED: "On its way", DELIVERED: "Delivered",
  RETURN_REQUESTED: "Return requested", RETURNED: "Returned", REFUNDED: "Refunded", CANCELLED: "Cancelled", FAILED: "Payment failed",
};
export const orderWords = (order: { status: string; paymentMethod: string }) => (order.status === "PENDING_PAYMENT" && order.paymentMethod === "COD" ? "Placed, pay on delivery" : (ORDER_WORDS[order.status] ?? order.status));

const PER_PAGE = 10;

export async function OrderList({ storeId, customerId, param, page = 1, limit = PER_PAGE }: { storeId: string; customerId: string; param: string; page?: number; limit?: number }) {
  const where = { storeId, customerId };
  const [total, orders] = await Promise.all([
    prisma.order.count({ where }),
    prisma.order.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "asc" }], skip: (page - 1) * limit, take: limit, include: { items: { select: { productNameSnapshot: true, quantity: true, imageUrlSnapshot: true } } } }),
  ]);
  if (total === 0) return <p className="text-sm">No orders yet. <Link href={storefrontPath(param, "/")} className="underline">Go to the shop</Link></p>;
  return (
    <ul className="divide-y divide-current/15 border-y border-current/15">
      {orders.map((o) => {
        const pieces = o.items.reduce((sum, i) => sum + i.quantity, 0);
        return (
          <li key={o.id} className="relative flex items-center gap-4 py-4 text-sm">
            <OrderPhoto url={o.items[0]?.imageUrlSnapshot} />
            <div className="min-w-0 flex-1">
              <Link href={storefrontPath(param, `/account/orders/${o.orderNumber}`)} className="font-medium underline-offset-4 after:absolute after:inset-0 hover:underline">Order {o.orderNumber}</Link>
              <p className="opacity-75">{o.createdAt.toLocaleDateString("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" })}, {o.items[0]?.productNameSnapshot}{pieces > 1 && ` and ${pieces - 1} more`}</p>
            </div>
            <p className="text-right">{formatPaise(o.totalInPaise)}<span className="block opacity-75">{orderWords(o)}</span></p>
          </li>
        );
      })}
    </ul>
  );
}
export const orderPages = (storeId: string, customerId: string) => prisma.order.count({ where: { storeId, customerId } }).then((n) => Math.max(1, Math.ceil(n / PER_PAGE)));
