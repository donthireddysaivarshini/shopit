import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getStoreByParam } from "@/lib/store-resolution";
import { buildInvoicePdfBuffer, InvoiceNotPossibleError } from "@/lib/gst/invoices";
import { canAccessOrder, isInvoiceAvailable } from "@/lib/order-access";

/** Reached as /order/<id>/invoice.pdf on the store's own host. */
export async function GET(
  _request: Request,
  context: { params: Promise<{ subdomain: string; orderId: string }> }
) {
  const { subdomain, orderId } = await context.params;
  const store = await getStoreByParam(subdomain);
  const order = store
    ? await prisma.order.findFirst({
        where: { id: orderId, storeId: store.id },
        select: { id: true, storeId: true, status: true, paymentStatus: true, customerId: true },
      })
    : null;

  // One answer for "does not exist", "not yours" and "no invoice", so ids cannot be probed.
  if (!store || !order || !(await canAccessOrder(order)) || !isInvoiceAvailable(order)) {
    return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
  }

  const built = await buildInvoicePdfBuffer(store.id, order.id).catch((err: unknown) => {
    if (err instanceof InvoiceNotPossibleError) return null;
    throw err;
  });
  if (!built) return new NextResponse("The invoice is not ready yet. Please ask the store.", { status: 409, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  const { pdf, filename } = built;
  return new NextResponse(new Uint8Array(pdf), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
