import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { buildInvoicePdfBuffer, generateCreditNoteForOrder, generateInvoiceForOrder } from "@/lib/gst/invoices";

describe("Phase 14 Atomic GST InvoiceSequence, CreditNote & PDF (IT-05 Integration)", () => {
  const suffix = `p14_${Date.now()}`;
  let userId: string;
  let storeId: string;
  const orderIds: string[] = [];

  beforeAll(async () => {
    const template = await prisma.template.findUniqueOrThrow({ where: { key: "minimal" } });
    const user = await prisma.user.create({
      data: { email: `${suffix}@test.local`, name: "P14 Owner", passwordHash: "x" },
    });
    userId = user.id;

    const store = await prisma.store.create({
      data: {
        ownerId: userId,
        name: `P14 Store ${suffix}`,
        subdomain: suffix,
        templateId: template.id,
        theme: template.defaultTheme as object,
        status: "ACTIVE",
      },
    });
    storeId = store.id;

    await prisma.taxSettings.create({
      data: { storeId, gstin: "29AAACP1234A1Z5", stateCode: "29", invoicePrefix: "INV", creditNotePrefix: "CN" },
    });

    const createdOrders = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        prisma.order.create({
          data: {
            storeId,
            orderNumber: `SO-${suffix}-${i}`,
            status: "CONFIRMED",
            customerName: `Buyer ${i}`,
            customerEmail: `b${i}@test.local`,
            customerPhone: "9876543210",
            shippingAddress: { addressLine: "1 MG Rd", city: "Bengaluru", pincode: "560001" },
            subtotalInPaise: 11800,
            totalInPaise: 11800,
            items: {
              create: {
                productNameSnapshot: "Coffee",
                priceInPaiseSnapshot: 11800,
                quantity: 1,
                gstRatePercentSnapshot: 18,
              },
            },
          },
        })
      )
    );
    orderIds.push(...createdOrders.map((o) => o.id));
  }, 30_000);

  afterAll(async () => {
    if (storeId) {
      await prisma.creditNote.deleteMany({ where: { storeId } });
      await prisma.invoice.deleteMany({ where: { storeId } });
      await prisma.invoiceSequence.deleteMany({ where: { storeId } });
      await prisma.taxSettings.deleteMany({ where: { storeId } });
      await prisma.order.deleteMany({ where: { storeId } });
      await prisma.store.deleteMany({ where: { id: storeId } });
    }
    if (userId) await prisma.user.deleteMany({ where: { id: userId } });
  });

  it("generates contiguous sequential GST invoices under concurrent Promise.all calls (IT-05)", async () => {
    const invoices = await Promise.all(orderIds.map((id) => generateInvoiceForOrder(storeId, id)));
    const numbers = invoices.map((i) => i.invoiceNumber).sort();
    expect(new Set(numbers).size).toBe(6);
    expect(numbers[0]).toMatch(/\/0001$/);
    expect(numbers[5]).toMatch(/\/0006$/);

    // Intra-state split check
    expect(invoices[0].cgstInPaise).toBe(900);
    expect(invoices[0].sgstInPaise).toBe(900);
    expect(invoices[0].igstInPaise).toBe(0);

    // PDF + Credit Note
    const { pdf } = await buildInvoicePdfBuffer(storeId, orderIds[0]);
    expect(pdf.subarray(0, 8).toString("utf8")).toBe("%PDF-1.4");

    const cn = await generateCreditNoteForOrder(storeId, orderIds[0], "Customer return");
    expect(cn.creditNoteNumber).toMatch(/^CN\/.*\/0001$/);
  }, 30_000);
});
