import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { invoicePdf } from "@/lib/gst/document-pdf";
import { canAccessOrder } from "@/lib/order-access";
import { getStoreByParam } from "@/lib/store-resolution";

export const dynamic = "force-dynamic";

/** Reached as /order/<id>/invoice.pdf on the store's own host; "?credit=<id>" is a credit note of this order. */
export async function GET(request: Request, context: { params: Promise<{ subdomain: string; orderId: string }> }) {
  const { subdomain, orderId } = await context.params;
  const store = await getStoreByParam(subdomain);
  const order = store && (await prisma.order.findFirst({ where: { id: orderId, storeId: store.id }, select: { id: true, storeId: true, customerId: true } }));
  // One answer for "does not exist", "not yours" and "not issued", so ids cannot be probed.
  const file = store && order && (await canAccessOrder(order)) ? await invoicePdf(store.id, order.id, new URL(request.url).searchParams.get("credit") ?? undefined) : null;
  if (!file) return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
  return new NextResponse(new Uint8Array(file.pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${file.filename}"`, "Cache-Control": "no-store" } });
}
