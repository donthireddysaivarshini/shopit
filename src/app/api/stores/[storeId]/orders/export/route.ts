import { requireStorePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { csvResponse, csvStream, rupees } from "@/lib/orders";
import { orderWhere, readOrderFilter, type OrderFilter } from "@/lib/orders/list";

export const dynamic = "force-dynamic";

const PAGE = 500;
const ORDER_COLUMNS = ["Order Number", "Date (India)", "Status", "Payment", "Delivery", "Payment Method", "Source", "Customer Name", "Customer Email", "Customer Phone", "City", "State", "Pincode", "Items (INR)", "Discount (INR)", "Shipping (INR)", "COD Fee (INR)", "Tax included (INR)", "Total (INR)", "Courier", "Tracking Number"];
const ITEM_COLUMNS = [...ORDER_COLUMNS, "Product", "Options", "SKU", "HSN", "Quantity", "Price (INR)", "Item discount (INR)", "Item total (INR)", "GST rate (%)", "Item tax (INR)", "Returned"];

async function* pages(storeId: string, filter: OrderFilter, perItem: boolean): AsyncGenerator<unknown[][]> {
  const where = orderWhere(storeId, filter);
  for (let cursor: string | undefined; ; ) {
    const orders = await prisma.order.findMany({
      where, orderBy: [{ placedAt: "desc" }, { id: "desc" }], take: PAGE, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      include: { items: { orderBy: { id: "asc" } }, shipments: { where: { status: { not: "CANCELLED" } }, orderBy: { createdAt: "asc" } } },
    });
    yield orders.flatMap((o) => {
      const address = (o.shippingAddress ?? {}) as { city?: string; state?: string; pincode?: string };
      const base = [
        o.orderNumber, o.placedAt.toLocaleString("sv-SE", { timeZone: "Asia/Kolkata" }), o.status, o.paymentStatus, o.fulfillmentStatus, o.paymentMethod, o.source, o.customerName, o.customerEmail, o.customerPhone, address.city, address.state, address.pincode,
        rupees(o.subtotalInPaise), rupees(o.discountInPaise), rupees(o.shippingInPaise), rupees(o.codFeeInPaise), o.taxInPaise === null ? "" : rupees(o.taxInPaise), rupees(o.totalInPaise), o.shipments.map((s) => s.courierName).join("; "), o.shipments.map((s) => s.awbNumber).join("; "),
      ];
      if (!perItem) return [base];
      return o.items.map((i) => [...base, i.productNameSnapshot, i.variantLabelSnapshot, i.skuSnapshot, i.hsnCodeSnapshot, i.quantity, rupees(i.priceInPaiseSnapshot), rupees(i.discountInPaise), rupees(i.priceInPaiseSnapshot * i.quantity - i.discountInPaise), i.gstRatePercentSnapshot, i.taxInPaise === null ? "" : rupees(i.taxInPaise), i.returnedQuantity]);
    });
    if (orders.length < PAGE) return;
    cursor = orders[orders.length - 1].id;
  }
}

/** Every order that fits the filter, one row per order or per item (AC-ORD-04). */
export async function GET(request: Request, context: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await context.params;
  const { store } = await requireStorePermission(storeId, "ORDERS_READ");
  const query = Object.fromEntries(new URL(request.url).searchParams);
  const perItem = query.rows === "items";
  return csvResponse(csvStream(perItem ? ITEM_COLUMNS : ORDER_COLUMNS, pages(storeId, readOrderFilter(query), perItem)), `${store.subdomain}-${perItem ? "order-items" : "orders"}.csv`);
}
