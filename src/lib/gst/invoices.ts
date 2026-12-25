import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/db";
import { computeGstLine, getIndianFinancialYear, indianStateCodeFromPincode } from "@/lib/gst/calculator";
import { renderSimplePdf } from "@/lib/gst/pdf";
import type { Prisma } from "@/generated/prisma/client";

async function nextSequenceNumberTx(
  tx: Prisma.TransactionClient,
  storeId: string,
  financialYear: string,
  docType: "INVOICE" | "CREDIT_NOTE"
): Promise<number> {
  // Ensure sequence row exists, then lock FOR UPDATE so concurrent invoices never collide or skip
  await tx.$executeRaw`
    INSERT INTO "InvoiceSequence" ("id", "storeId", "financialYear", "docType", "lastNumber")
    VALUES (${`seq_${randomBytes(8).toString("hex")}`}, ${storeId}, ${financialYear}, ${docType}, 0)
    ON CONFLICT ("storeId", "financialYear", "docType") DO NOTHING
  `;
  const rows = await tx.$queryRaw<{ id: string; lastNumber: number }[]>`
    SELECT id, "lastNumber" FROM "InvoiceSequence"
    WHERE "storeId" = ${storeId} AND "financialYear" = ${financialYear} AND "docType" = ${docType}
    FOR UPDATE
  `;
  const current = rows[0];
  if (!current) throw new Error("Failed to acquire invoice sequence lock.");
  const next = current.lastNumber + 1;
  await tx.invoiceSequence.update({ where: { id: current.id }, data: { lastNumber: next } });
  return next;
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

    const fy = getIndianFinancialYear();
    const seq = await nextSequenceNumberTx(tx, storeId, fy, "INVOICE");
    const prefix = taxSettings?.invoicePrefix || "INV";
    const invoiceNumber = `${prefix}/${storeId.slice(-4).toUpperCase()}/${fy}/${String(seq).padStart(4, "0")}`;

    const sellerGstin = taxSettings?.gstin || profile?.gstin || null;
    const sellerStateCode = taxSettings?.stateCode || profile?.stateCode || "29";
    const addr = (order.shippingAddress ?? {}) as { pincode?: string };
    const buyerStateCode = indianStateCodeFromPincode(addr.pincode ?? "560001");
    const isIntraState = sellerStateCode === buyerStateCode;
    const isBillOfSupply = Boolean(taxSettings?.isCompositionScheme) || !sellerGstin;
    const pricesIncludeTax = taxSettings?.pricesIncludeTax ?? true;

    const computedLines = order.items.map((item) => {
      const calc = computeGstLine({
        unitPriceInPaise: item.priceInPaiseSnapshot,
        quantity: item.quantity,
        gstRatePercent: item.gstRatePercentSnapshot ?? 18,
        pricesIncludeTax,
        isIntraState,
        isBillOfSupply,
      });
      return {
        description: item.variantLabelSnapshot
          ? `${item.productNameSnapshot} (${item.variantLabelSnapshot})`
          : item.productNameSnapshot,
        hsnCode: item.hsnCodeSnapshot ?? null,
        quantity: item.quantity,
        gstRatePercent: isBillOfSupply ? 0 : (item.gstRatePercentSnapshot ?? 18),
        ...calc,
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
    const seq = await nextSequenceNumberTx(tx, storeId, fy, "CREDIT_NOTE");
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
