import { NextResponse } from "next/server";
import { requireStorePermission } from "@/lib/dal";
import { invoicePdf } from "@/lib/gst/document-pdf";

export const dynamic = "force-dynamic";

/** Only shows what was issued; opening a document never makes one (B-02). */
export async function GET(_request: Request, context: { params: Promise<{ storeId: string; orderId: string }> }) {
  const { storeId, orderId } = await context.params;
  await requireStorePermission(storeId, "ORDERS_READ");
  const file = await invoicePdf(storeId, orderId);
  if (!file) return new NextResponse("This order has no invoice yet.", { status: 404 });
  return new NextResponse(new Uint8Array(file.pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${file.filename}"`, "Cache-Control": "no-store" } });
}
