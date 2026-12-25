import { NextResponse } from "next/server";
import { requireStorePermission } from "@/lib/dal";
import { getStoreCustomersCrm, serializeCustomersCsv } from "@/lib/analytics";

export async function GET(
  request: Request,
  context: { params: Promise<{ storeId: string }> }
) {
  const { storeId } = await context.params;
  await requireStorePermission(storeId, "CUSTOMERS_READ");
  const url = new URL(request.url);
  const q = url.searchParams.get("q")?.trim();

  const rows = await getStoreCustomersCrm(storeId, q);
  const csv = serializeCustomersCsv(rows);
  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="customers-${storeId}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
