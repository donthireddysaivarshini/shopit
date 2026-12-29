import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { getStoreCustomersCrm, getStoreKpiSummary, serializeCustomersCsv } from "@/lib/analytics";

describe("Phase 17 Analytics v2 SQL KPIs & Customer CRM (Integration)", () => {
  const suffix = `p17_${Date.now()}`;
  let userId: string;
  let storeId: string;

  beforeAll(async () => {
    const template = await prisma.template.findUniqueOrThrow({ where: { key: "minimal" } });
    const user = await prisma.user.create({
      data: { email: `${suffix}@test.local`, name: "P17 Owner", passwordHash: "x" },
    });
    userId = user.id;

    const store = await prisma.store.create({
      data: {
        ownerId: userId,
        name: `P17 Store ${suffix}`,
        subdomain: suffix,
        templateId: template.id,
        theme: template.defaultTheme as object,
        status: "ACTIVE",
      },
    });
    storeId = store.id;

    const cust = await prisma.customer.create({
      data: { storeId, phone: "+919876543210", name: "=EvilName", email: "c@test.local" },
    });

    await prisma.order.createMany({
      data: [
        {
          storeId,
          customerId: cust.id,
          orderNumber: `SO-${suffix}-1`,
          status: "CONFIRMED",
          paymentMethod: "PHONEPE",
          paymentStatus: "PAID",
          customerName: "C",
          customerEmail: "c@test.local",
          customerPhone: "+919876543210",
          shippingAddress: {},
          subtotalInPaise: 40000,
          totalInPaise: 40000,
        },
        {
          storeId,
          customerId: cust.id,
          orderNumber: `SO-${suffix}-2`,
          status: "DELIVERED",
          paymentMethod: "COD",
          paymentStatus: "PAID",
          customerName: "C",
          customerEmail: "c@test.local",
          customerPhone: "+919876543210",
          shippingAddress: {},
          subtotalInPaise: 60000,
          totalInPaise: 60000,
        },
      ],
    });
  });

  afterAll(async () => {
    if (storeId) {
      await prisma.order.deleteMany({ where: { storeId } });
      await prisma.customer.deleteMany({ where: { storeId } });
      await prisma.store.deleteMany({ where: { id: storeId } });
    }
    if (userId) await prisma.user.deleteMany({ where: { id: userId } });
  });

  it("reconciles SQL KPI totals and Customer CRM spend accurately with formula-safe CSV", async () => {
    const kpis = await getStoreKpiSummary(storeId, 30);
    expect(kpis.totalRevenueInPaise).toBe(100000);
    expect(kpis.paidOrderCount).toBe(2);
    expect(kpis.aovInPaise).toBe(50000);

    const crm = await getStoreCustomersCrm(storeId);
    expect(crm).toHaveLength(1);
    expect(crm[0].orderCount).toBe(2);
    expect(crm[0].totalSpendInPaise).toBe(100000);

    const csv = serializeCustomersCsv(crm);
    expect(csv).toContain("'=EvilName");
    expect(csv).toContain("1000.00");
  });
});
