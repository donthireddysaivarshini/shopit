import { prisma } from "@/lib/db";
import { computeGstLine, getIndianFinancialYear, indianStateCodeFromPincode } from "@/lib/gst/calculator";
import type { Prisma } from "@/generated/prisma/client";
import { renderSimplePdf } from "@/lib/gst/pdf";
import { loadSellerTax } from "@/lib/checkout/quote";
import { chargesByRate, splitTax, taxInside } from "@/lib/checkout/totals";
import { effectiveTaxChoice, gstRateFor } from "@/lib/gst/tax-rules";
import { nextNumberTx } from "@/lib/orders/numbers";

export class InvoiceNotPossibleError extends Error {}

type OrderWithItems = Prisma.OrderGetPayload<{ include: { items: true } }>;

/** The lines of the invoice are the numbers saved on the order; no rate is looked up again (§5). */
function copyOrderLines(order: OrderWithItems, sameState: boolean) {
  const row = (description: string, hsnCode: string | null, quantity: number, gstRatePercent: number, totalInPaise: number, taxInPaise: number) => ({
    description, hsnCode, quantity, gstRatePercent, totalInPaise, taxableInPaise: totalInPaise - taxInPaise, totalTaxInPaise: taxInPaise, ...splitTax(taxInPaise, sameState),
  });
  const goods = order.items.map((item) => {
    const net = item.priceInPaiseSnapshot * item.quantity - item.discountInPaise;
    return { net, rate: item.gstRatePercentSnapshot ?? 0, line: row(item.variantLabelSnapshot ? `${item.productNameSnapshot} (${item.variantLabelSnapshot})` : item.productNameSnapshot, item.hsnCodeSnapshot, item.quantity, item.gstRatePercentSnapshot ?? 0, net, item.taxInPaise ?? 0) };
  });
  const charges = chargesByRate(order.shippingInPaise + order.codFeeInPaise, goods.map((g) => ({ netInPaise: g.net, ratePercent: g.rate })));
  return [...goods.map((g) => g.line), ...charges.map((c) => row("Delivery and handling", null, 1, c.ratePercent, c.amountInPaise, c.taxInPaise))];
}

/** Products sold without a GST rate: the rate the merchant has chosen since then is taken once, for the date of the order. */
async function fillMissingRatesTx(tx: Prisma.TransactionClient, order: OrderWithItems): Promise<void> {
  const open = order.items.filter((item) => item.gstRatePercentSnapshot === null);
  if (open.length === 0) return;
  const [seller, products] = await Promise.all([loadSellerTax(order.storeId, tx), tx.product.findMany({ where: { storeId: order.storeId, id: { in: open.flatMap((i) => i.productId ?? []) } }, select: { id: true, taxClassKey: true, gstRatePercent: true } })]);
  for (const item of open) {
    const net = item.priceInPaiseSnapshot * item.quantity - item.discountInPaise;
    const own = products.find((p) => p.id === item.productId) ?? { taxClassKey: null, gstRatePercent: null };
    const rate = gstRateFor(effectiveTaxChoice(own, seller.defaultTax), net / item.quantity, order.placedAt);
    if (rate === null) throw new InvoiceNotPossibleError(`Choose a GST rate for "${item.productNameSnapshot}" first, then open the invoice again.`);
    item.gstRatePercentSnapshot = rate;
    item.taxInPaise = taxInside(net, rate);
    await tx.orderItem.update({ where: { id: item.id }, data: { gstRatePercentSnapshot: rate, taxInPaise: item.taxInPaise } });
  }
  const goods = order.items.map((i) => ({ netInPaise: i.priceInPaiseSnapshot * i.quantity - i.discountInPaise, ratePercent: i.gstRatePercentSnapshot }));
  const charges = chargesByRate(order.shippingInPaise + order.codFeeInPaise, goods).reduce((sum, c) => sum + c.taxInPaise, 0);
  await tx.order.update({ where: { id: order.id }, data: { taxInPaise: order.items.reduce((sum, i) => sum + (i.taxInPaise ?? 0), 0) + charges } });
}

export async function generateInvoiceForOrder(storeId: string, orderId: string) {
  const existing = await prisma.invoice.findFirst({
    where: { storeId, orderId },
    include: { lines: true },
  });
  if (existing) return existing;

  return prisma.$transaction(async (tx) => {
    const again = await tx.invoice.findFirst({ where: { storeId, orderId }, include: { lines: true } });
    if (again) return again;

    const [order, taxSettings, profile] = await Promise.all([
      tx.order.findFirst({ where: { id: orderId, storeId }, include: { items: true } }),
      tx.taxSettings.findUnique({ where: { storeId } }),
      tx.storeProfile.findUnique({ where: { storeId } }),
    ]);
    if (!order) throw new Error("Order not found.");

    if (order.taxInPaise !== null) await fillMissingRatesTx(tx, order);
    const fy = getIndianFinancialYear();
    const seq = await nextNumberTx(tx, storeId, fy, "INVOICE");
    const prefix = taxSettings?.invoicePrefix || "INV";
    const invoiceNumber = `${prefix}/${storeId.slice(-4).toUpperCase()}/${fy}/${String(seq).padStart(4, "0")}`;

    const sellerGstin = taxSettings?.gstin || profile?.gstin || null;
    const sellerStateCode = taxSettings?.stateCode || profile?.stateCode || "29";
    const addr = (order.shippingAddress ?? {}) as { pincode?: string; stateCode?: string };
    const buyerStateCode = addr.stateCode ?? indianStateCodeFromPincode(addr.pincode ?? "560001");
    const isIntraState = sellerStateCode === buyerStateCode;
    const isBillOfSupply = Boolean(taxSettings?.isCompositionScheme) || !sellerGstin;

    const computedLines = order.taxInPaise !== null ? copyOrderLines(order, isIntraState) : order.items.map((item) => {
      // Orders from before Phase 8 kept no tax; they are calculated as they always were.
      const gstRatePercent = item.gstRatePercentSnapshot ?? 18;
      return {
        description: item.variantLabelSnapshot ? `${item.productNameSnapshot} (${item.variantLabelSnapshot})` : item.productNameSnapshot,
        hsnCode: item.hsnCodeSnapshot,
        quantity: item.quantity,
        gstRatePercent: isBillOfSupply ? 0 : gstRatePercent,
        ...computeGstLine({ unitPriceInPaise: item.priceInPaiseSnapshot, quantity: item.quantity, gstRatePercent, pricesIncludeTax: taxSettings?.pricesIncludeTax ?? true, isIntraState, isBillOfSupply }),
      };
    });

    const taxableInPaise = computedLines.reduce((s, l) => s + l.taxableInPaise, 0);
    const cgstInPaise = computedLines.reduce((s, l) => s + l.cgstInPaise, 0);
    const sgstInPaise = computedLines.reduce((s, l) => s + l.sgstInPaise, 0);
    const igstInPaise = computedLines.reduce((s, l) => s + l.igstInPaise, 0);
    const totalTaxInPaise = cgstInPaise + sgstInPaise + igstInPaise;

    return tx.invoice.create({
      data: {
        storeId,
        orderId: order.id,
        invoiceNumber,
        financialYear: fy,
        type: isBillOfSupply ? "BILL_OF_SUPPLY" : "TAX_INVOICE",
        sellerGstin,
        sellerStateCode,
        buyerStateCode,
        isIntraState,
        subtotalInPaise: order.subtotalInPaise,
        taxableInPaise,
        cgstInPaise,
        sgstInPaise,
        igstInPaise,
        totalTaxInPaise,
        totalInPaise: order.totalInPaise,
        lines: {
          create: computedLines.map((l) => ({
            description: l.description,
            hsnCode: l.hsnCode,
            quantity: l.quantity,
            gstRatePercent: l.gstRatePercent,
            taxableInPaise: l.taxableInPaise,
            cgstInPaise: l.cgstInPaise,
            sgstInPaise: l.sgstInPaise,
            igstInPaise: l.igstInPaise,
            totalInPaise: l.totalInPaise,
          })),
        },
      },
      include: { lines: true },
    });
  }, { maxWait: 15_000, timeout: 30_000 });
}

export async function generateCreditNoteForOrder(storeId: string, orderId: string, reason: string) {
  const invoice = await generateInvoiceForOrder(storeId, orderId);
  return prisma.$transaction(async (tx) => {
    const taxSettings = await tx.taxSettings.findUnique({ where: { storeId } });
    const fy = getIndianFinancialYear();
    const seq = await nextNumberTx(tx, storeId, fy, "CREDIT_NOTE");
    const prefix = taxSettings?.creditNotePrefix || "CN";
    const creditNoteNumber = `${prefix}/${storeId.slice(-4).toUpperCase()}/${fy}/${String(seq).padStart(4, "0")}`;

    return tx.creditNote.create({
      data: {
        storeId,
        invoiceId: invoice.id,
        orderId,
        creditNoteNumber,
        financialYear: fy,
        reason,
        taxableInPaise: invoice.taxableInPaise,
        cgstInPaise: invoice.cgstInPaise,
        sgstInPaise: invoice.sgstInPaise,
        igstInPaise: invoice.igstInPaise,
        totalInPaise: invoice.totalInPaise,
      },
    });
  }, { maxWait: 15_000, timeout: 30_000 });
}

export async function buildInvoicePdfBuffer(storeId: string, orderId: string): Promise<{ pdf: Buffer; filename: string }> {
  const [invoice, store, order] = await Promise.all([
    generateInvoiceForOrder(storeId, orderId),
    prisma.store.findUniqueOrThrow({ where: { id: storeId }, select: { name: true } }),
    prisma.order.findUniqueOrThrow({ where: { id: orderId } }),
  ]);

  const lines: string[] = [
    `${invoice.type === "TAX_INVOICE" ? "TAX INVOICE" : "BILL OF SUPPLY"} - ${invoice.invoiceNumber}`,
    `Seller: ${store.name}${invoice.sellerGstin ? ` | GSTIN: ${invoice.sellerGstin}` : ""}`,
    `Order: ${order.orderNumber} | Date: ${invoice.issuedAt.toISOString().slice(0, 10)}`,
    `Buyer: ${order.customerName} (${order.customerPhone})`,
    `Place of Supply: State ${invoice.buyerStateCode ?? "-"} (${invoice.isIntraState ? "Intra-State" : "Inter-State"})`,
    "------------------------------------------------------------",
    ...invoice.lines.map(
      (l) =>
        `${l.description.slice(0, 28)} x${l.quantity} | Tax ${l.gstRatePercent}% | INR ${(l.totalInPaise / 100).toFixed(2)}`
    ),
    "------------------------------------------------------------",
    `Taxable Value: INR ${(invoice.taxableInPaise / 100).toFixed(2)}`,
    `CGST: INR ${(invoice.cgstInPaise / 100).toFixed(2)} | SGST: INR ${(invoice.sgstInPaise / 100).toFixed(2)} | IGST: INR ${(invoice.igstInPaise / 100).toFixed(2)}`,
    `Total Invoice Value: INR ${(invoice.totalInPaise / 100).toFixed(2)}`,
  ];

  return {
    pdf: renderSimplePdf(lines),
    filename: `${invoice.invoiceNumber.replace(/\//g, "-")}.pdf`,
  };
}
