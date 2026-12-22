import { NextResponse } from "next/server";
import { checkPagePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { escapeCsvCell } from "@/lib/catalog";

export async function GET(
  _req: Request,
  context: { params: Promise<{ storeId: string }> }
) {
  const { storeId } = await context.params;
  const ctx = await checkPagePermission(storeId, "CATALOG_READ");
  if (!ctx.allowed) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const products = await prisma.product.findMany({
    where: { storeId, deletedAt: null },
    include: { category: { select: { slug: true } } },
    orderBy: { createdAt: "desc" },
  });

  const header = [
    "name",
    "slug",
    "description",
    "priceRupees",
    "mrpRupees",
    "sku",
    "hsnCode",
    "gstRatePercent",
    "inventory",
    "categorySlug",
    "imageUrl",
    "status",
  ].join(",");

  const lines = products.map((p) =>
    [
      escapeCsvCell(p.name),
      escapeCsvCell(p.slug),
      escapeCsvCell(p.description),
      escapeCsvCell((p.priceInPaise / 100).toFixed(2)),
      escapeCsvCell(p.mrpInPaise !== null ? (p.mrpInPaise / 100).toFixed(2) : ""),
      escapeCsvCell(p.sku),
      escapeCsvCell(p.hsnCode),
      escapeCsvCell(p.gstRatePercent),
      escapeCsvCell(p.inventory),
      escapeCsvCell(p.category?.slug),
      escapeCsvCell(p.images[0] ?? ""),
      escapeCsvCell(p.status),
    ].join(",")
  );

  const csv = [header, ...lines].join("\r\n");

  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${ctx.store.subdomain}-products.csv"`,
    },
  });
}
