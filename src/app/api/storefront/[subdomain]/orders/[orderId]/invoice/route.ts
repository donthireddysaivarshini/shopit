import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getStoreByParam } from "@/lib/store-resolution";
import { buildInvoicePdfBuffer } from "@/lib/gst/invoices";
import { getAuthenticatedShopper, verifyOrderAccessToken } from "@/lib/shopper-auth";

const PAID_ORDER_STATUSES = new Set(["PAID", "FULFILLED", "DELIVERED"]);

export async function GET(
  request: Request,
  context: { params: Promise<{ subdomain: string; orderId: string }> }
) {
  const { subdomain, orderId } = await context.params;
  const store = await getStoreByParam(subdomain);
  if (!store) return NextResponse.json({ error: "Store not found" }, { status: 404 });

  const url = new URL(request.url);
  const token = url.searchParams.get("token");
  const hasValidToken = verifyOrderAccessToken(orderId, store.id, token);
  const shopper = hasValidToken ? null : await getAuthenticatedShopper(store.id);

  if (!hasValidToken && !shopper) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const order = await prisma.order.findFirst({
    where: { id: orderId, storeId: store.id },
    select: { id: true, status: true, paymentStatus: true, customerId: true },
  });
  if (!order) {
    return NextResponse.json({ error: "Order not found" }, { status: 404 });
  }

  if (!hasValidToken && shopper && order.customerId !== shopper.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const isPaid = order.paymentStatus === "PAID" || PAID_ORDER_STATUSES.has(order.status);
  if (!isPaid) {
    return NextResponse.json({ error: "Invoice is available only for paid orders" }, { status: 404 });
  }

  const { pdf, filename } = await buildInvoicePdfBuffer(store.id, order.id);
  return new NextResponse(new Uint8Array(pdf), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
