import { readOrderingSettings } from "@/lib/store-settings";
import { prisma } from "@/lib/db";
import { amountInWords, PdfPage } from "@/lib/gst/pdf";
import { creditNoteLines, type CreditNoteLine } from "@/lib/gst/invoices";
import { INDIAN_STATE_CODES } from "@/lib/gstin";

/** Invoice, bill of supply and credit note as PDF, from saved values only (§10.3 to 10.5). Null: not issued. */
export type DocumentFile = { pdf: Buffer; filename: string };

export const money = (paise: number) => (paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const day = (d: Date) => d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
export const state = (code: string | null) => (code ? `${INDIAN_STATE_CODES[code] ?? "State"} (${code})` : "-");

export async function invoicePdf(storeId: string, orderId: string, creditNoteId?: string): Promise<DocumentFile | null> {
  const invoice = await prisma.invoice.findFirst({ where: { storeId, orderId }, include: { lines: { orderBy: { id: "asc" } }, order: true, store: { select: { name: true, settings: true, profile: true, taxSettings: true } } } });
  if (!invoice) return null;
  const note = creditNoteId ? await prisma.creditNote.findFirst({ where: { id: creditNoteId, storeId, orderId } }) : null;
  if (creditNoteId && !note) return null;
  const { order, store } = invoice;
  const lines: CreditNoteLine[] = note ? ((await creditNoteLines([note])).get(note.id) ?? []) : invoice.lines;
  const document = note ?? invoice;
  const number = note ? note.creditNoteNumber : invoice.invoiceNumber;
  const withTax = invoice.type === "TAX_INVOICE";
  const seller = (store.profile?.registeredAddress ?? {}) as { addressLine?: string; city?: string; pincode?: string };
  const buyer = (order.billingAddress ?? order.shippingAddress ?? {}) as { recipientName?: string; addressLine?: string; addressLine2?: string | null; landmark?: string | null; city?: string; state?: string; pincode?: string };

  // Food businesses have to print it on every bill.
  const { fssai } = readOrderingSettings(store.settings);

  const p = new PdfPage();
  const middle = 310;
  p.text(p.left, note ? "CREDIT NOTE" : withTax ? "TAX INVOICE" : "BILL OF SUPPLY", { size: 16, bold: true }).text(p.right, number, { size: 12, bold: true, align: "right" }).down(20);
  p.text(p.right, `Date: ${day(document.issuedAt)}`, { align: "right" }).text(p.left, `Order ${order.orderNumber} of ${day(order.placedAt)}`).down(13);
  if (note) p.text(p.left, `For ${withTax ? "invoice" : "bill"} ${invoice.invoiceNumber} of ${day(invoice.issuedAt)}. Reason: ${note.reason.slice(0, 80)}`).down(13);
  p.line().down(8);

  const top = p.y;
  p.text(p.left, "Sold by", { bold: true }).down(13);
  const legal = store.taxSettings?.legalName || store.profile?.businessLegalName;
  for (const part of [legal || store.name, legal && legal !== store.name ? store.name : "", seller.addressLine, [seller.city, seller.pincode].filter(Boolean).join(" "), `State: ${state(invoice.sellerStateCode)}`, invoice.sellerGstin && `GSTIN: ${invoice.sellerGstin}`, fssai && `FSSAI licence: ${fssai}`]) if (part) p.paragraph(p.left, part, 250);
  const bottom = p.y;
  p.y = top;
  p.text(middle, "Billed to", { bold: true }).down(13);
  for (const part of [buyer.recipientName ?? order.customerName, buyer.addressLine, buyer.addressLine2, buyer.landmark, [buyer.city, buyer.pincode].filter(Boolean).join(" "), buyer.state, `Phone: ${order.customerPhone}`, `Place of supply: ${state(invoice.buyerStateCode)}`]) if (part) p.paragraph(middle, part, 245);
  p.y = Math.max(p.y, bottom) + 8;

  const columns = withTax
    ? [{ x: 285, t: "HSN" }, { x: 315, t: "Qty" }, { x: 380, t: "Taxable" }, { x: 412, t: "GST" }, { x: 480, t: "Tax" }, { x: p.right, t: "Total" }]
    : [{ x: 370, t: "HSN" }, { x: 420, t: "Qty" }, { x: p.right, t: "Total" }];
  const nameWidth = columns[0].x - p.left - 42;
  const head = () => {
    p.line().down(5).text(p.left, "Item", { bold: true });
    for (const c of columns) p.text(c.x, c.t, { bold: true, align: "right" });
    p.down(14).line().down(5);
  };
  head();
  for (const l of lines) {
    const name = p.wrap(l.description, nameWidth);
    if (p.need(name.length * 12 + 6)) head();
    const tax = l.cgstInPaise + l.sgstInPaise + l.igstInPaise;
    const cells = withTax ? [l.hsnCode ?? "", l.quantity ? String(l.quantity) : "", money(l.taxableInPaise), `${l.gstRatePercent}%`, money(tax), money(l.totalInPaise)] : [l.hsnCode ?? "", l.quantity ? String(l.quantity) : "", money(l.totalInPaise)];
    cells.forEach((cell, i) => p.text(columns[i].x, cell, { align: "right" }));
    for (const row of name) p.text(p.left, row).down(12);
    p.down(3);
  }
  p.need(150);
  p.line().down(7);
  const total = (label: string, amount: number, bold = false) => p.text(400, label, { bold, align: "right" }).text(p.right, money(amount), { bold, align: "right" }).down(bold ? 16 : 13);
  if (withTax) {
    total("Taxable value", document.taxableInPaise);
    for (const [label, amount] of invoice.isIntraState ? ([["CGST", document.cgstInPaise], ["SGST", document.sgstInPaise]] as const) : ([["IGST", document.igstInPaise]] as const)) total(label, amount);
  }
  total(note ? "Credited, Rs." : "Total, Rs.", document.totalInPaise, true);
  p.paragraph(p.left, amountInWords(document.totalInPaise), p.right - p.left, { bold: true }).down(6);
  if (withTax) p.text(p.left, "Tax payable on reverse charge: No").down(13);
  if (store.taxSettings?.isCompositionScheme) p.text(p.left, "Composition taxable person, not eligible to collect tax on supplies").down(13);
  p.down(22).text(p.right, `For ${legal || store.name}`, { align: "right" }).down(13).text(p.right, "Authorised signatory", { align: "right" });
  return { pdf: p.toBuffer(), filename: `${number.replaceAll("/", "-")}.pdf` };
}
