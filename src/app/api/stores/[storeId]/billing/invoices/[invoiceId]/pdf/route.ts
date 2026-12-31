import { NextResponse } from "next/server";
import { billingInvoicePdf } from "@/lib/billing/invoice-pdf";
import { requireStorePermission } from "@/lib/dal";

export const dynamic = "force-dynamic";

/** Shopit's invoice to the merchant. */
export async function GET(_request: Request, context: { params: Promise<{ storeId: string; invoiceId: string }> }) {
  const { storeId, invoiceId } = await context.params;
  await requireStorePermission(storeId, "BILLING_MANAGE");
  const file = await billingInvoicePdf(storeId, invoiceId);
  if (!file) return new NextResponse("Not found", { status: 404 });
  return new NextResponse(new Uint8Array(file.pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${file.filename}"`, "Cache-Control": "no-store" } });
}
