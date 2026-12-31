import { taxChoiceValue } from "@/lib/gst/tax-rules";
import { NextResponse } from "next/server";
import { escapeCsvCell } from "@/lib/catalog";
import { IMPORT_COLUMNS } from "@/lib/catalog/product-import";
import { checkPagePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

const PAGE = 200;

/** All products in the format the import reads, one row per variant, sent page by page. */
async function* csvRows(storeId: string): AsyncGenerator<string> {
  yield `\uFEFF${IMPORT_COLUMNS.join(",")}\r\n`;
  let cursor: string | undefined;
  for (;;) {
    const products = await prisma.product.findMany({
      where: { storeId, deletedAt: null },
      orderBy: { id: "asc" },
      take: PAGE,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      include: {
        category: { select: { slug: true } },
        variants: { orderBy: { sortOrder: "asc" } },
        media: { orderBy: { position: "asc" }, select: { media: { select: { url: true } } } },
      },
    });
    if (products.length === 0) return;
    const rupees = (paise: number | null) => (paise === null ? "" : (paise / 100).toFixed(2));
    for (const p of products) {
      const variants = p.variants.some((v) => v.isActive) ? p.variants : [null];
      for (const [i, v] of variants.entries()) {
        const saved = v?.optionValues as Record<string, string> | undefined;
        const options = v ? Object.entries(saved && Object.keys(saved).length > 0 ? saved : { [v.optionName]: v.optionValue }) : [];
        const first = i === 0;
        const row: Partial<Record<(typeof IMPORT_COLUMNS)[number], string | number | null>> = {
          ...(first && {
            name: p.name, description: p.description, shortDescription: p.shortDescription, status: p.status, categorySlug: p.category?.slug,
            brand: p.brand, productType: p.productType, tags: p.tags.join(", "), hsnCode: p.hsnCode, gstRatePercent: taxChoiceValue(p),
            countryOfOrigin: p.countryOfOrigin, imageUrls: p.media.map((m) => m.media.url).join(" | "),
          }),
          slug: p.slug,
          ...Object.fromEntries(options.flatMap(([name, value], n) => [[`option${n + 1}Name`, name], [`option${n + 1}Value`, value]])),
          priceRupees: rupees(v ? v.priceInPaise ?? p.priceInPaise + v.priceAdjustmentInPaise : p.priceInPaise),
          mrpRupees: rupees(v ? v.mrpInPaise : p.mrpInPaise),
          inventory: (v ?? p).inventory,
          sku: (v ?? p).sku,
          barcode: (v ?? p).barcode,
          weightGrams: (v ?? p).weightGrams,
          onSale: v ? (v.isActive ? "yes" : "no") : "",
        };
        yield `${IMPORT_COLUMNS.map((column) => escapeCsvCell(row[column])).join(",")}\r\n`;
      }
    }
    cursor = products[products.length - 1].id;
  }
}

export async function GET(_req: Request, context: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await context.params;
  const ctx = await checkPagePermission(storeId, "CATALOG_READ");
  if (!ctx.allowed) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const rows = csvRows(storeId);
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { value, done } = await rows.next();
      if (done) controller.close();
      else controller.enqueue(encoder.encode(value));
    },
    async cancel() {
      await rows.return(undefined);
    },
  });
  return new NextResponse(stream, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${ctx.store.subdomain}-products.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
