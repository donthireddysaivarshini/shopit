import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireStorePermission } from "@/lib/dal";
import { serializeGstr1Csv } from "@/lib/gst/calculator";

export async function GET(
  _request: Request,
  context: { params: Promise<{ storeId: string }> }
) {
  const { storeId } = await context.params;
  await requireStorePermission(storeId, "ORDERS_READ");

  const invoices = await prisma.invoice.findMany({
    where: { storeId },
    orderBy: { issuedAt: "desc" },
    take: 5000,
  });

  const csv = serializeGstr1Csv(invoices);
  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="gstr1-${storeId}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
