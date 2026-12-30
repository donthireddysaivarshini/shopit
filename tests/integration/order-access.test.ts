import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { issueInvoice } from "@/lib/gst/invoices";
import { cookieJar } from "../lib/request-context";
import { createTwoStoreFixture, type TwoStoreFixture } from "../fixtures/two-stores";

/** C0 N-8 (AC-CUS-02): an order opens only for its owner or with a valid private link. */
vi.mock("next/headers", async () => (await import("../lib/request-context")).nextHeadersMock);
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("@/lib/auth", () => ({ auth: async () => null }));

import { GET as openLink } from "@/app/storefront/[subdomain]/order/[orderId]/access/route";
import { GET as invoice } from "@/app/api/storefront/[subdomain]/orders/[orderId]/invoice/route";
import { GET as status } from "@/app/api/storefront/[subdomain]/orders/[orderId]/status/route";
import ConfirmationPage from "@/app/storefront/[subdomain]/order/[orderId]/confirmation/page";
import { canAccessOrder, createOrderAccessToken, grantOrderAccess } from "@/lib/order-access";
import { createShopperToken, getShopperCookieName } from "@/lib/shopper-auth";

describe("Order access", () => {
  let fx: TwoStoreFixture;
  let order: { id: string; storeId: string; customerId: string | null; accessVersion: number };
  let ownerId: string;

  const ctx = (subdomain: string, orderId = order.id) => ({ params: Promise.resolve({ subdomain, orderId }), searchParams: Promise.resolve({}) });
  const req = (query = "") => new Request(`http://demo.localhost:3000/x${query}`);

  beforeAll(async () => {
    fx = await createTwoStoreFixture("oa");
    const customer = await prisma.customer.create({ data: { storeId: fx.storeA.id, phone: "+919811111111", name: "Owner", hasAccount: true } });
    ownerId = customer.id;
    order = await prisma.order.create({
      data: {
        storeId: fx.storeA.id, customerId: customer.id, orderNumber: `OA-${Date.now()}`, status: "CONFIRMED", paymentStatus: "PAID",
        customerName: "A", customerEmail: "a@example.com", customerPhone: "9811111111", shippingAddress: { pincode: "560001" },
        subtotalInPaise: 10500, totalInPaise: 10500,
        items: { create: { productNameSnapshot: "Kurta", priceInPaiseSnapshot: 10500, quantity: 1 } },
      },
    });
    await issueInvoice(fx.storeA.id, order.id);
  });
  beforeEach(() => cookieJar.clear());
  afterAll(async () => {
    await prisma.creditNote.deleteMany({ where: { storeId: fx.storeA.id } });
    await prisma.invoice.deleteMany({ where: { storeId: fx.storeA.id } });
    await prisma.order.deleteMany({ where: { storeId: fx.storeA.id } });
    await fx.cleanup();
  });

  it("an order id alone opens nothing", async () => {
    expect((await invoice(req(), ctx(fx.storeA.subdomain))).status).toBe(404);
    expect((await status(req(), ctx(fx.storeA.subdomain))).status).toBe(404);
    await expect(ConfirmationPage(ctx(fx.storeA.subdomain))).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("the private link opens the order, its status and its invoice, and removes the token from the address", async () => {
    const res = await openLink(req(`?t=${createOrderAccessToken(order)}`), ctx(fx.storeA.subdomain));
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(`/order/${order.id}/confirmation`);
    expect((await status(req(), ctx(fx.storeA.subdomain))).status).toBe(200);
    const pdf = await invoice(req(), ctx(fx.storeA.subdomain));
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get("content-type")).toBe("application/pdf");
    await expect(ConfirmationPage(ctx(fx.storeA.subdomain))).resolves.toBeTruthy();
  });

  it("refuses expired, changed, cancelled and foreign links", async () => {
    const good = createOrderAccessToken(order);
    const attempts = [
      "", "abc", `${good}x`, createOrderAccessToken(order, -1),
      createOrderAccessToken({ ...order, accessVersion: order.accessVersion + 1 }),
      createOrderAccessToken({ ...order, storeId: fx.storeB.id }),
      createOrderAccessToken({ ...order, id: "ord_other" }),
    ];
    for (const t of attempts) {
      expect((await openLink(req(`?t=${encodeURIComponent(t)}`), ctx(fx.storeA.subdomain))).status, t).toBe(404);
    }
    expect((await openLink(req(`?t=${good}`), ctx(fx.storeB.subdomain))).status).toBe(404);
    expect(cookieJar.size).toBe(0);
  });

  it("the owner may open it, another customer may not", async () => {
    const as = (customerId: string) =>
      cookieJar.set(getShopperCookieName(fx.storeA.id), createShopperToken({ customerId, storeId: fx.storeA.id, sessionVersion: 1 }));
    as(ownerId);
    expect(await canAccessOrder(order)).toBe(true);
    const other = await prisma.customer.create({ data: { storeId: fx.storeA.id, phone: "+919822222222", name: "Other", hasAccount: true } });
    as(other.id);
    expect(await canAccessOrder(order)).toBe(false);
  });

  it("the browser remembers the last five orders, and only for one store", async () => {
    for (let i = 0; i < 6; i++) await grantOrderAccess(fx.storeA.id, `o${i}`);
    const can = (id: string, storeId = fx.storeA.id) => canAccessOrder({ id, storeId, customerId: null });
    expect(await can("o5")).toBe(true);
    expect(await can("o0")).toBe(false);
    expect(await can("o5", fx.storeB.id)).toBe(false);
  });

  it("asking for the invoice of an unpaid order gives nothing and makes nothing (B-02)", async () => {
    const open = await prisma.order.create({ data: { storeId: fx.storeA.id, orderNumber: `OB-${Date.now()}`, status: "PENDING_PAYMENT", customerName: "A", customerEmail: "a@example.com", customerPhone: "9811111111", shippingAddress: {}, subtotalInPaise: 100, totalInPaise: 100 } });
    await grantOrderAccess(fx.storeA.id, open.id);
    expect((await invoice(req(), ctx(fx.storeA.subdomain, open.id))).status).toBe(404);
    expect(await prisma.invoice.count({ where: { orderId: open.id } })).toBe(0);
  });
});
