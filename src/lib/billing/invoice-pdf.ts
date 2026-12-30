import { platformSeller } from "@/lib/billing/pricing";
import { prisma } from "@/lib/db";
import { day, money, state, type DocumentFile } from "@/lib/gst/document-pdf";
import { amountInWords, PdfPage } from "@/lib/gst/pdf";

/** SAC of cloud software services. To be confirmed by the accountant (OPEN_QUESTIONS). */
const SAC = "998319";

/** Shopit's invoice to the merchant. */
export async function billingInvoicePdf(storeId: string, invoiceId: string): Promise<DocumentFile | null> {
  const invoice = await prisma.billingInvoice.findFirst({ where: { id: invoiceId, storeId }, include: { store: { select: { name: true, owner: { select: { name: true, email: true } }, profile: true } } } });
  if (!invoice) return null;
  const seller = platformSeller();
  const { profile, owner, name } = invoice.store;
  const address = (profile?.registeredAddress ?? {}) as { addressLine?: string; city?: string; pincode?: string };
  const p = new PdfPage();
  const middle = 310;
  p.text(p.left, invoice.gstInPaise > 0 ? "TAX INVOICE" : "INVOICE", { size: 16, bold: true }).text(p.right, invoice.invoiceNumber, { size: 12, bold: true, align: "right" }).down(20);
  p.text(p.right, `Date: ${day(invoice.issuedAt)}`, { align: "right" }).down(13).line().down(8);
  const top = p.y;
  p.text(p.left, "From", { bold: true }).down(13);
  for (const part of [seller.legalName, seller.address, seller.gstin && `GSTIN: ${seller.gstin}`, seller.stateCode && `State: ${state(seller.stateCode)}`]) if (part) p.paragraph(p.left, part, 250);
  const bottom = p.y;
  p.y = top;
  p.text(middle, "Billed to", { bold: true }).down(13);
  for (const part of [profile?.businessLegalName || owner.name || name, name, address.addressLine, [address.city, address.pincode].filter(Boolean).join(" "), profile?.gstin && `GSTIN: ${profile.gstin}`, profile?.stateCode && `Place of supply: ${state(profile.stateCode)}`, owner.email]) if (part) p.paragraph(middle, part, 245);
  p.y = Math.max(p.y, bottom) + 8;
  p.line().down(5).text(p.left, "Service", { bold: true }).text(400, "SAC", { bold: true, align: "right" }).text(p.right, "Amount", { bold: true, align: "right" }).down(14).line().down(5);
  const plan = `Shopit ${invoice.planKey[0].toUpperCase()}${invoice.planKey.slice(1)} plan, ${invoice.billingCycle === "YEARLY" ? "one year" : "one month"}`;
  p.text(p.left, plan).text(400, SAC, { align: "right" }).text(p.right, money(invoice.subtotalInPaise + invoice.discountInPaise), { align: "right" }).down(12);
  p.text(p.left, `${day(invoice.periodStart)} to ${day(invoice.periodEnd)}`).down(18).line().down(6);
  const sums: [string, number][] = [
    ...(invoice.discountInPaise > 0 ? [[`Discount${invoice.couponCode ? ` (${invoice.couponCode})` : ""}`, -invoice.discountInPaise] as [string, number]] : []),
    ...(invoice.gstInPaise > 0 ? [["Taxable amount", invoice.subtotalInPaise] as [string, number]] : []),
    ...([["CGST 9%", invoice.cgstInPaise], ["SGST 9%", invoice.sgstInPaise], ["IGST 18%", invoice.igstInPaise]] as [string, number][]).filter(([, n]) => n > 0),
  ];
  for (const [label, amount] of sums) p.text(400, label, { align: "right" }).text(p.right, money(amount), { align: "right" }).down(13);
  p.text(400, "Total, paid", { bold: true, align: "right" }).text(p.right, `Rs. ${money(invoice.totalInPaise)}`, { bold: true, align: "right" }).down(18);
  p.text(p.left, amountInWords(invoice.totalInPaise)).down(13);
  if (invoice.providerPaymentId) p.text(p.left, `Payment ${invoice.providerPaymentId}`).down(13);
  return { pdf: p.toBuffer(), filename: `${invoice.invoiceNumber.replaceAll("/", "-")}.pdf` };
}
