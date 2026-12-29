import { NextResponse } from "next/server";
import { requireStorePermission } from "@/lib/dal";
import { buildInvoicePdfBuffer, InvoiceNotPossibleError } from "@/lib/gst/invoices";

export async function GET(
  _request: Request,
  context: { params: Promise<{ storeId: string; orderId: string }> }
) {
  const { storeId, orderId } = await context.params;
  await requireStorePermission(storeId, "ORDERS_READ");

  const built = await buildInvoicePdfBuffer(storeId, orderId).catch((err: unknown) => {
    if (err instanceof InvoiceNotPossibleError) return err.message;
    throw err;
  });
  if (typeof built === "string") return new NextResponse(built, { status: 409, headers: { "Content-Type": "text/plain; charset=utf-8" } });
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
