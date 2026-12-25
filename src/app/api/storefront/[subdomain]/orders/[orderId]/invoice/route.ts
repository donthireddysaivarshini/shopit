import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getStoreByParam } from "@/lib/store-resolution";
import { buildInvoicePdfBuffer } from "@/lib/gst/invoices";

export async function GET(
  _request: Request,
  context: { params: Promise<{ subdomain: string; orderId: string }> }
) {
  const { subdomain, orderId } = await context.params;
  const store = await getStoreByParam(subdomain);
  if (!store) return NextResponse.json({ error: "Store not found" }, { status: 404 });

  const order = await prisma.order.findFirst({
    where: { id: orderId, storeId: store.id },
    select: { id: true, status: true },
  });
  if (!order || order.status === "FAILED" || order.status === "CANCELLED") {
    return NextResponse.json({ error: "Invoice not available for this order" }, { status: 404 });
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
