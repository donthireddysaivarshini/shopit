import { NextResponse } from "next/server";
import { requireStorePermission } from "@/lib/dal";
import { buildInvoicePdfBuffer } from "@/lib/gst/invoices";

export async function GET(
  _request: Request,
  context: { params: Promise<{ storeId: string; orderId: string }> }
) {
  const { storeId, orderId } = await context.params;
  await requireStorePermission(storeId, "ORDERS_READ");

  const { pdf, filename } = await buildInvoicePdfBuffer(storeId, orderId);
  return new NextResponse(new Uint8Array(pdf), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
