import { NextResponse } from "next/server";
import { requireStorePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { invoicePdf } from "@/lib/gst/document-pdf";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ storeId: string; creditNoteId: string }> }) {
  const { storeId, creditNoteId } = await context.params;
  await requireStorePermission(storeId, "ORDERS_READ");
  const note = await prisma.creditNote.findFirst({ where: { id: creditNoteId, storeId }, select: { orderId: true } });
  const file = note && (await invoicePdf(storeId, note.orderId, creditNoteId));
  if (!file) return new NextResponse("Credit note not found.", { status: 404 });
  return new NextResponse(new Uint8Array(file.pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${file.filename}"`, "Cache-Control": "no-store" } });
}
