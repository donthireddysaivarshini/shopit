import { requireStorePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { creditNoteLines, type CreditNoteLine } from "@/lib/gst/invoices";
import { csvResponse, csvStream, rupees } from "@/lib/orders";
import { dayRange, readOrderFilter } from "@/lib/orders/list";

export const dynamic = "force-dynamic";

const PAGE = 500;
const COLUMNS = ["Document type", "Document number", "Date", "Original invoice", "Place of supply (state code)", "HSN", "Quantity", "GST rate (%)", "Taxable value (INR)", "CGST (INR)", "SGST (INR)", "IGST (INR)", "Document total (INR)"];
type Head = { type: string; number: string; at: Date; original: string; state: string | null; total: number };

/** One row per document and rate; credit notes are negative (§10.6). */
function rows(head: Head, lines: CreditNoteLine[], sign: 1 | -1): unknown[][] {
  const amount = (paise: number) => rupees(sign * paise);
  return [...new Set(lines.map((l) => l.gstRatePercent))].sort((a, b) => a - b).map((rate) => {
    const part = lines.filter((l) => l.gstRatePercent === rate);
    const sum = (key: "quantity" | "taxableInPaise" | "cgstInPaise" | "sgstInPaise" | "igstInPaise") => part.reduce((total, l) => total + l[key], 0);
    return [head.type, head.number, head.at.toLocaleDateString("sv-SE", { timeZone: "Asia/Kolkata" }), head.original, head.state, [...new Set(part.flatMap((l) => l.hsnCode ?? []))].join("; "), sign * sum("quantity"), rate, amount(sum("taxableInPaise")), amount(sum("cgstInPaise")), amount(sum("sgstInPaise")), amount(sum("igstInPaise")), amount(head.total)];
  });
}

async function* pages(storeId: string, issuedAt: { gte?: Date; lt?: Date }): AsyncGenerator<unknown[][]> {
  const page = (cursor?: string) => ({ where: { storeId, issuedAt }, orderBy: [{ issuedAt: "asc" as const }, { id: "asc" as const }], take: PAGE, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) });
  for (let cursor: string | undefined; ; ) {
    const found = await prisma.invoice.findMany({ ...page(cursor), include: { lines: true } });
    yield found.flatMap((i) => rows({ type: i.type === "TAX_INVOICE" ? "Invoice" : "Bill of supply", number: i.invoiceNumber, at: i.issuedAt, original: "", state: i.buyerStateCode, total: i.totalInPaise }, i.lines, 1));
    if (found.length < PAGE) break;
    cursor = found[found.length - 1].id;
  }
  for (let cursor: string | undefined; ; ) {
    const found = await prisma.creditNote.findMany({ ...page(cursor), include: { invoice: true } });
    const lines = await creditNoteLines(found);
    // Credit notes from before Phase 10 kept only their sums.
    yield found.flatMap((n) => rows({ type: "Credit note", number: n.creditNoteNumber, at: n.issuedAt, original: n.invoice.invoiceNumber, state: n.invoice.buyerStateCode, total: n.totalInPaise }, lines.get(n.id) ?? [{ description: "", hsnCode: null, quantity: 0, gstRatePercent: 0, taxableInPaise: n.taxableInPaise, cgstInPaise: n.cgstInPaise, sgstInPaise: n.sgstInPaise, igstInPaise: n.igstInPaise, totalInPaise: n.totalInPaise }], -1));
    if (found.length < PAGE) return;
    cursor = found[found.length - 1].id;
  }
}

export async function GET(request: Request, context: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await context.params;
  const { store } = await requireStorePermission(storeId, "ORDERS_READ");
  const { from, to } = readOrderFilter(Object.fromEntries(new URL(request.url).searchParams));
  if (!from || !to || from > to) return new Response("Choose the first and the last day of the report.", { status: 400 });
  return csvResponse(csvStream(COLUMNS, pages(storeId, dayRange(from, to))), `${store.subdomain}-gst-${from}-${to}.csv`);
}
