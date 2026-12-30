import type { CreditNote, Invoice, InvoiceLine, Prisma } from "@/generated/prisma/client";
import { loadSellerTax } from "@/lib/checkout/quote";
import { chargesByRate, splitTax, taxInside } from "@/lib/checkout/totals";
import { prisma } from "@/lib/db";
import { computeGstLine, getIndianFinancialYear, indianStateCodeFromPincode } from "@/lib/gst/calculator";
import { effectiveTaxChoice, gstRateFor } from "@/lib/gst/tax-rules";
import { nextNumberTx } from "@/lib/orders/numbers";
import { allocateRefund, type RefundableLine, type ReturnedPieces } from "@/lib/orders/refund-lines";
import { addOrderEventTx, lockOrderTx, ORDER_TX, SYSTEM, type Actor } from "@/lib/orders/service";
import { isLiveShipment } from "@/lib/orders/states";

/** The reason is shown to the merchant. */
export class InvoiceNotPossibleError extends Error {}

type Tx = Prisma.TransactionClient;
type OrderWithItems = Prisma.OrderGetPayload<{ include: { items: true } }>;
const ITEMS = { include: { items: { orderBy: { id: "asc" as const } } } };

type DocumentLine = RefundableLine & { description: string; hsnCode: string | null; gstRatePercent: number; taxableInPaise: number; totalTaxInPaise: number };

/** The lines are the numbers saved on the order; no rate is looked up again (§5). Goods first, then delivery. */
function documentLines(order: OrderWithItems, isBillOfSupply: boolean, processedInPaise = 0): DocumentLine[] {
  const goods = order.items.map((item) => {
    const net = item.priceInPaiseSnapshot * item.quantity - item.discountInPaise;
    // Orders from before Phase 8 kept no tax; they are calculated as they always were.
    const rate = isBillOfSupply ? 0 : (item.gstRatePercentSnapshot ?? (order.taxInPaise === null ? 18 : 0));
    const tax = isBillOfSupply ? 0 : order.taxInPaise === null ? computeGstLine({ unitPriceInPaise: item.priceInPaiseSnapshot, quantity: item.quantity, gstRatePercent: rate, pricesIncludeTax: true, isIntraState: true, isBillOfSupply }).totalTaxInPaise : (item.taxInPaise ?? 0);
    return {
      orderItemId: item.id as string | null, quantity: item.quantity, netInPaise: net, refundedInPaise: item.refundedInPaise,
      description: item.variantLabelSnapshot ? `${item.productNameSnapshot} (${item.variantLabelSnapshot})` : item.productNameSnapshot,
      hsnCode: item.hsnCodeSnapshot, gstRatePercent: rate, taxableInPaise: net - tax, totalTaxInPaise: tax,
    };
  });
  // What went back and is not on a line of goods was for delivery.
  let refunded = processedInPaise - goods.reduce((sum, g) => sum + g.refundedInPaise, 0);
  const charges = chargesByRate(order.shippingInPaise + order.codFeeInPaise, goods.map((g) => ({ netInPaise: g.netInPaise, ratePercent: g.gstRatePercent }))).map((c) => {
    const refundedInPaise = Math.min(c.amountInPaise, Math.max(0, refunded));
    refunded -= refundedInPaise;
    return { orderItemId: null, quantity: 1, netInPaise: c.amountInPaise, refundedInPaise, description: "Delivery and handling", hsnCode: null, gstRatePercent: c.ratePercent, taxableInPaise: c.amountInPaise - c.taxInPaise, totalTaxInPaise: c.taxInPaise };
  });
  return [...goods, ...charges];
}

/** Products sold without a GST rate: the rate the merchant has chosen since then is taken once, for the date of the order. */
async function fillMissingRatesTx(tx: Tx, order: OrderWithItems): Promise<void> {
  const open = order.items.filter((item) => item.gstRatePercentSnapshot === null);
  if (open.length === 0) return;
  const seller = await loadSellerTax(order.storeId, tx);
  const products = await tx.product.findMany({ where: { storeId: order.storeId, id: { in: open.flatMap((i) => i.productId ?? []) } }, select: { id: true, taxClassKey: true, gstRatePercent: true } });
  const found = open.map((item) => {
    const net = item.priceInPaiseSnapshot * item.quantity - item.discountInPaise;
    const own = products.find((p) => p.id === item.productId) ?? { taxClassKey: null, gstRatePercent: null };
    const rate = seller.chargesGst ? gstRateFor(effectiveTaxChoice(own, seller.defaultTax), net / item.quantity, order.placedAt) : 0;
    if (rate === null) throw new InvoiceNotPossibleError(`Choose a GST rate for "${item.productNameSnapshot}" first, then issue the invoice again.`);
    return { item, rate, tax: taxInside(net, rate) };
  });
  // Nothing is written before every rate is known, because the caller may go on without an invoice.
  for (const { item, rate, tax } of found) {
    item.gstRatePercentSnapshot = rate;
    item.taxInPaise = tax;
    await tx.orderItem.update({ where: { id: item.id }, data: { gstRatePercentSnapshot: rate, taxInPaise: tax } });
  }
  const goods = order.items.map((i) => ({ netInPaise: i.priceInPaiseSnapshot * i.quantity - i.discountInPaise, ratePercent: i.gstRatePercentSnapshot }));
  const charges = chargesByRate(order.shippingInPaise + order.codFeeInPaise, goods).reduce((sum, c) => sum + c.taxInPaise, 0);
  await tx.order.update({ where: { id: order.id }, data: { taxInPaise: order.items.reduce((sum, i) => sum + (i.taxInPaise ?? 0), 0) + charges } });
}

/** AC-GST-01, §10.1: paid, or on its way. */
function whyNoInvoice(order: { status: string; paymentStatus: string; totalInPaise: number }, hasParcel: boolean): string | null {
  if (["CANCELLED", "FAILED"].includes(order.status)) return "This order is closed.";
  if (order.totalInPaise === 0) return "This order costs nothing, so there is no invoice.";
  if (["PAID", "COD_COLLECTED", "PARTIALLY_REFUNDED"].includes(order.paymentStatus)) return null;
  return hasParcel ? null : "An invoice is made when the order is paid, or when a cash order is packed.";
}

/** At most 16 signs, without gaps: INV/26-27/00001 (§10.2). */
async function nextDocumentNumberTx(tx: Tx, storeId: string, kind: "INVOICE" | "CREDIT_NOTE", rawPrefix: string) {
  const financialYear = getIndianFinancialYear();
  const number = await nextNumberTx(tx, storeId, financialYear, kind);
  const prefix = rawPrefix.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4) || (kind === "INVOICE" ? "INV" : "CN");
  return { financialYear, number: `${prefix}/${financialYear.slice(2)}/${String(number).padStart(5, "0")}` };
}

/** Issues the invoice once. The order row must be locked. */
export async function issueInvoiceTx(tx: Tx, storeId: string, orderId: string, actor: Actor = SYSTEM): Promise<Invoice & { lines: InvoiceLine[] }> {
  const existing = await tx.invoice.findFirst({ where: { storeId, orderId }, include: { lines: true } });
  if (existing) return existing;
  const order = await tx.order.findFirstOrThrow({ where: { id: orderId, storeId }, ...ITEMS });
  const shipments = await tx.shipment.findMany({ where: { orderId }, select: { status: true, direction: true } });
  const reason = whyNoInvoice(order, shipments.some((s) => isLiveShipment(s) && s.status !== "PENDING"));
  if (reason) throw new InvoiceNotPossibleError(reason);

  if (order.taxInPaise !== null) await fillMissingRatesTx(tx, order);
  const taxSettings = await tx.taxSettings.findUnique({ where: { storeId } });
  const profile = await tx.storeProfile.findUnique({ where: { storeId } });
  const sellerGstin = taxSettings?.gstin || profile?.gstin || null;
  const sellerStateCode = taxSettings?.stateCode || profile?.stateCode || sellerGstin?.slice(0, 2) || "29";
  const address = (order.shippingAddress ?? {}) as { pincode?: string; stateCode?: string };
  const buyerStateCode = address.stateCode ?? indianStateCodeFromPincode(address.pincode ?? "560001");
  const isIntraState = sellerStateCode === buyerStateCode;
  const isBillOfSupply = Boolean(taxSettings?.isCompositionScheme) || !sellerGstin;
  const lines = documentLines(order, isBillOfSupply).map((l) => ({
    description: l.description, hsnCode: l.hsnCode, quantity: l.quantity, gstRatePercent: l.gstRatePercent, taxableInPaise: l.taxableInPaise, totalInPaise: l.netInPaise, ...splitTax(l.totalTaxInPaise, isIntraState),
  }));
  const sum = (key: "taxableInPaise" | "cgstInPaise" | "sgstInPaise" | "igstInPaise") => lines.reduce((total, l) => total + l[key], 0);
  const [cgstInPaise, sgstInPaise, igstInPaise] = [sum("cgstInPaise"), sum("sgstInPaise"), sum("igstInPaise")];

  const { financialYear, number } = await nextDocumentNumberTx(tx, storeId, "INVOICE", taxSettings?.invoicePrefix ?? "INV");
  const invoice = await tx.invoice.create({
    data: {
      storeId, orderId, invoiceNumber: number, financialYear, type: isBillOfSupply ? "BILL_OF_SUPPLY" : "TAX_INVOICE", sellerGstin, sellerStateCode, buyerStateCode, isIntraState,
      subtotalInPaise: order.subtotalInPaise, taxableInPaise: sum("taxableInPaise"), cgstInPaise, sgstInPaise, igstInPaise, totalTaxInPaise: cgstInPaise + sgstInPaise + igstInPaise, totalInPaise: order.totalInPaise,
      lines: { create: lines },
    },
    include: { lines: true },
  });
  await addOrderEventTx(tx, order, { type: "INVOICE_ISSUED", message: `Invoice ${number} issued.`, actor, visible: true, metadata: { invoiceId: invoice.id } });
  return invoice;
}

/** For payments and parcels: they must never fail because a tax rate is missing. The order page then shows the button. */
export async function tryIssueInvoiceTx(tx: Tx, storeId: string, orderId: string, actor: Actor = SYSTEM): Promise<void> {
  await issueInvoiceTx(tx, storeId, orderId, actor).catch((err: unknown) => {
    if (!(err instanceof InvoiceNotPossibleError)) throw err;
  });
}

export async function issueInvoice(storeId: string, orderId: string, actor: Actor = SYSTEM) {
  return prisma.$transaction(async (tx) => {
    await lockOrderTx(tx, storeId, orderId);
    return issueInvoiceTx(tx, storeId, orderId, actor);
  }, ORDER_TX);
}

const processedSum = (tx: Tx | typeof prisma, orderId: string, notRefundId?: string) =>
  tx.refund.aggregate({ _sum: { amountInPaise: true }, where: { orderId, status: "PROCESSED", payment: { isSurplus: false }, ...(notRefundId ? { id: { not: notRefundId } } : {}) } }).then((r) => r._sum.amountInPaise ?? 0);

/** The lines of an order with what can still go back on each. Used for the offer in the dialog and for the booking. */
export async function refundableLines(tx: Tx | typeof prisma, storeId: string, orderId: string, notRefundId?: string): Promise<DocumentLine[]> {
  const order = await tx.order.findFirstOrThrow({ where: { id: orderId, storeId }, ...ITEMS });
  const invoice = await tx.invoice.findUnique({ where: { orderId }, select: { type: true } });
  return documentLines(order, invoice?.type === "BILL_OF_SUPPLY", await processedSum(tx, orderId, notRefundId));
}

export type CreditNoteLine = { description: string; hsnCode: string | null; quantity: number; gstRatePercent: number; taxableInPaise: number; cgstInPaise: number; sgstInPaise: number; igstInPaise: number; totalInPaise: number };

/**
 * Books money that went back on the lines, and writes the credit note when there is an invoice (§10.5).
 * One per refund. Without a refund it cancels the whole invoice of a cash order that was never paid.
 */
export async function bookRefundTx(tx: Tx, input: { storeId: string; orderId: string; refundId: string | null; amountInPaise: number; items?: ReturnedPieces; reason: string; actor: Actor }): Promise<void> {
  const { storeId, orderId, refundId, amountInPaise } = input;
  const lines = await refundableLines(tx, storeId, orderId, refundId ?? undefined);
  const amounts = allocateRefund(lines, amountInPaise, input.items);
  if (refundId) for (const [i, line] of lines.entries()) if (line.orderItemId && amounts[i] > 0) await tx.orderItem.update({ where: { id: line.orderItemId }, data: { refundedInPaise: { increment: amounts[i] } } });

  const invoice = await tx.invoice.findUnique({ where: { orderId } });
  if (!invoice) return;
  const earlier = await tx.creditNote.aggregate({ _sum: { totalInPaise: true }, where: { invoiceId: invoice.id } });
  if ((earlier._sum.totalInPaise ?? 0) + amountInPaise > invoice.totalInPaise) return; // the sum never exceeds the invoice
  const parts: CreditNoteLine[] = lines.flatMap((line, i) => {
    if (amounts[i] === 0) return [];
    const taxOf = (total: number) => (total >= line.netInPaise ? line.totalTaxInPaise : taxInside(total, line.gstRatePercent));
    // From total to total, so that several credit notes add up to the tax of the invoice.
    const tax = taxOf(line.refundedInPaise + amounts[i]) - taxOf(line.refundedInPaise);
    const pieces = input.items?.find((p) => p.orderItemId === line.orderItemId)?.quantity ?? (amounts[i] >= line.netInPaise ? line.quantity : 0);
    return [{ description: line.description, hsnCode: line.hsnCode, quantity: pieces, gstRatePercent: line.gstRatePercent, taxableInPaise: amounts[i] - tax, ...splitTax(tax, invoice.isIntraState), totalInPaise: amounts[i] }];
  });
  const sum = (key: "taxableInPaise" | "cgstInPaise" | "sgstInPaise" | "igstInPaise") => parts.reduce((total, l) => total + l[key], 0);
  const settings = await tx.taxSettings.findUnique({ where: { storeId }, select: { creditNotePrefix: true } });
  const { financialYear, number } = await nextDocumentNumberTx(tx, storeId, "CREDIT_NOTE", settings?.creditNotePrefix ?? "CN");
  const note = await tx.creditNote.create({
    data: { storeId, orderId, invoiceId: invoice.id, refundId, creditNoteNumber: number, financialYear, reason: input.reason, taxableInPaise: sum("taxableInPaise"), cgstInPaise: sum("cgstInPaise"), sgstInPaise: sum("sgstInPaise"), igstInPaise: sum("igstInPaise"), totalInPaise: amountInPaise },
  });
  // The timeline is never changed, so it also keeps the lines of the document.
  await addOrderEventTx(tx, { id: orderId, storeId }, { type: "CREDIT_NOTE_ISSUED", message: `Credit note ${number} issued.`, actor: input.actor, visible: true, metadata: { creditNoteId: note.id, lines: parts } });
}

export async function creditNoteLines(notes: Pick<CreditNote, "id" | "orderId">[]): Promise<Map<string, CreditNoteLine[]>> {
  const events = await prisma.orderEvent.findMany({ where: { orderId: { in: notes.map((n) => n.orderId) }, type: "CREDIT_NOTE_ISSUED" }, select: { metadata: true } });
  return new Map(events.map(({ metadata }) => {
    const { creditNoteId, lines } = metadata as unknown as { creditNoteId: string; lines: CreditNoteLine[] };
    return [creditNoteId, lines];
  }));
}
