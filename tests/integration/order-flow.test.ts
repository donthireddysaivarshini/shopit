import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { cookieJar, visitStore } from "../lib/request-context";
import { createTwoStoreFixture, type TwoStoreFixture } from "../fixtures/two-stores";

/** Phase 10: AC-ORD-01 to 04, AC-RET-01, 02, AC-GST-01, 03 through the real actions and routes. */
const session = vi.hoisted(() => ({ id: "" }));
vi.mock("next/headers", async () => (await import("../lib/request-context")).nextHeadersMock);
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), unstable_cache: (load: unknown) => load }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  },
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("@/lib/auth", () => ({ auth: async () => (session.id ? { user: session } : null) }));

import { processOrderRefundAction, recordPaymentAction } from "@/lib/actions/integration-actions";
import { addOrderNoteAction, bulkConfirmOrdersAction, cancelOrderAction, changeOrderStatusAction, confirmOrderAction, createManualOrderAction, editOrderContactAction, issueInvoiceAction } from "@/lib/actions/order-actions";
import { updateAfterSaleSettingsAction } from "@/lib/actions/checkout-settings-actions";
import { answerProblemReportAction, createOrderShipmentAction, editParcelTrackingAction, markCodRemittedAction, refundReturnAction, resolveExchangeAction, updateReturnRequestAction, updateShipmentStatusAction } from "@/lib/actions/shipping-actions";
import { buyAgainAction, cancelMyOrderAction, lookupOrderAction, reportProblemAction, requestOrderReturnAction } from "@/lib/actions/shopper-order-actions";
import { GET as exportOrders } from "@/app/api/stores/[storeId]/orders/export/route";
import { GET as gstReport } from "@/app/api/stores/[storeId]/reports/gstr1/route";
import { GET as creditNotePdf } from "@/app/api/stores/[storeId]/credit-notes/[creditNoteId]/pdf/route";
import { GET as invoiceFile } from "@/app/api/stores/[storeId]/invoices/[orderId]/pdf/route";
import { GET as shopperInvoice } from "@/app/api/storefront/[subdomain]/orders/[orderId]/invoice/route";
import { POST as returnPhoto } from "@/app/storefront/[subdomain]/order/[orderId]/return-photo/route";
import { getGuestCart } from "@/lib/cart";
import { findStockDrift, moveStockTx, recordOpeningStockTx, reserveOrDeductStockTx } from "@/lib/inventory";
import { grantOrderAccess } from "@/lib/order-access";
import { renderStoreEmail } from "@/lib/notifications/render";
import { loadTracking } from "@/lib/orders/tracking";
import { applyPaymentResult } from "@/lib/payments/service";
import { resetMemoryRateLimitsForTests } from "@/lib/rate-limit";

const NONE = { error: null };
const form = (entries: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(entries)) fd.set(k, v);
  return fd;
};

describe("Orders from the payment to the return", () => {
  let fx: TwoStoreFixture;
  let storeId: string;
  let sub: string;
  let n = 0;

  type Line = { price: number; quantity: number; stock?: number };
  /** An order as the checkout makes it: 5% GST inside, delivery 105.00, buyer in Maharashtra, seller in Karnataka. */
  async function open(method: "MOCK" | "COD" | "MANUAL", lines: Line[] = [{ price: 105000, quantity: 2 }], over: { stock?: boolean } = {}) {
    const k = (n += 1); // several orders are opened at the same moment
    const tax = (amount: number) => amount - Math.round((amount * 100) / 105);
    const products = await Promise.all(lines.map((l, i) => prisma.product.create({ data: { storeId, name: `Saree ${k}.${i}`, slug: `o${k}-${i}`, description: "d", priceInPaise: l.price, inventory: l.stock ?? 10 } })));
    await prisma.$transaction((tx) => recordOpeningStockTx(tx, storeId, products.map((p) => p.id)));
    const subtotal = lines.reduce((s, l) => s + l.price * l.quantity, 0);
    const total = subtotal + 10500;
    const order = await prisma.order.create({
      data: {
        storeId, orderNumber: `OF-${Date.now()}-${k}`, status: method === "MOCK" ? "PENDING_PAYMENT" : "CONFIRMED", paymentMethod: method, paymentStatus: method === "COD" ? "COD_PENDING" : "UNPAID", customerName: "Asha", customerEmail: "asha@flow.test", customerPhone: "+919800000001",
        shippingAddress: { addressLine: "12 Hill Road", city: "Pune", state: "Maharashtra", stateCode: "27", pincode: "411001" }, subtotalInPaise: subtotal, shippingInPaise: 10500, totalInPaise: total, taxInPaise: lines.reduce((s, l) => s + tax(l.price * l.quantity), 0) + tax(10500),
        items: { create: lines.map((l, i) => ({ productId: products[i].id, productNameSnapshot: products[i].name, skuSnapshot: `SKU-${k}-${i}`, hsnCodeSnapshot: "5208", priceInPaiseSnapshot: l.price, quantity: l.quantity, gstRatePercentSnapshot: 5, taxInPaise: tax(l.price * l.quantity) })) },
        payments: { create: { storeId, purpose: "STOREFRONT_ORDER", provider: method, status: "PENDING", amountInPaise: total, merchantTransactionId: `mt_o_${Date.now()}_${k}`, providerOrderId: method === "MOCK" ? `mock_${k}` : null } },
      },
      include: { items: { orderBy: { id: "asc" } }, payments: true },
    });
    if (over.stock !== false) await prisma.$transaction((tx) => reserveOrDeductStockTx(tx, { storeId, orderId: order.id, lines: products.map((p, i) => ({ productId: p.id, quantity: lines[i].quantity })), immediateDeduct: method !== "MOCK" }));
    await grantOrderAccess(storeId, order.id);
    const byProduct = products.map((p) => order.items.find((i) => i.productId === p.id)!.id);
    return {
      id: order.id, total, items: byProduct,
      pay: () => applyPaymentResult(order.payments[0].id, { status: "COMPLETED", amountInPaise: total, currency: "INR", providerPaymentId: `p_${k}`, method: "upi" }, "WEBHOOK"),
      row: () => prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: { items: true, events: { orderBy: { createdAt: "asc" } }, shipments: { orderBy: { createdAt: "asc" } }, refunds: { orderBy: { createdAt: "asc" } }, creditNotes: { orderBy: { issuedAt: "asc" } }, invoice: { include: { lines: true } }, returnRequests: { orderBy: { createdAt: "asc" } } } }),
      stock: async () => Promise.all(products.map(async (p) => (await prisma.product.findUniqueOrThrow({ where: { id: p.id } })).inventory)),
    };
  }
  type Opened = Awaited<ReturnType<typeof open>>;
  const paidOrder = async (lines?: Line[]) => {
    const o = await open("MOCK", lines);
    expect(await o.pay()).toBe("CONFIRMED");
    return o;
  };
  const OWN = { own: { courierName: "India Post", trackingNumber: "IP1", trackingUrl: "https://track.test/1" } };
  const pack = async (o: Opened, items?: { orderItemId: string; quantity: number }[]) => {
    expect(await createOrderShipmentAction(storeId, o.id, { ...OWN, items })).toMatchObject({ ok: true });
    return (await o.row()).shipments.at(-1)!.id;
  };
  const move = (shipmentId: string, ...steps: string[]) => steps.reduce((last, to) => last.then(async () => updateShipmentStatusAction(storeId, shipmentId, to)), Promise.resolve({ ok: true } as { ok: boolean; error?: string }));
  const delivered = async (lines?: Line[]) => {
    const o = await paidOrder(lines);
    expect(await move(await pack(o), "PICKED_UP", "DELIVERED")).toEqual({ ok: true });
    expect((await o.row()).status).toBe("DELIVERED");
    return o;
  };
  const ask = (o: Opened, items: { orderItemId: string; quantity: number }[], over: object = {}) => requestOrderReturnAction(sub, o.id, { items, type: "RETURN", reason: "Size or fit", ...over });

  beforeAll(async () => {
    fx = await createTwoStoreFixture("ordf");
    storeId = fx.storeA.id;
    sub = fx.storeA.subdomain;
    await prisma.taxSettings.create({ data: { storeId, gstin: "29AAACP1234A1Z5", stateCode: "29", invoicePrefix: "INV", creditNotePrefix: "CN" } });
    await prisma.merchantIntegration.create({ data: { storeId, provider: "MOCK", isEnabled: true, credentialsEnc: "", credentialMask: "" } });
    session.id = fx.storeA.ownerId;
    expect((await updateAfterSaleSettingsAction(storeId, NONE, form({ returnsEnabled: "on", windowDays: "7", exchangeEnabled: "on", shopperCanCancel: "on" }))).error).toBeNull();
  });
  beforeEach(() => {
    session.id = fx.storeA.ownerId;
    cookieJar.clear();
    visitStore(sub);
    resetMemoryRateLimitsForTests();
  });
  afterAll(async () => {
    // Whatever happened above: stock equals its history (AC-INV-02).
    expect(await findStockDrift(storeId)).toEqual([]);
    for (const table of [prisma.creditNote, prisma.invoice, prisma.refund, prisma.returnRequest, prisma.order] as { deleteMany: (a: object) => Promise<unknown> }[]) await table.deleteMany({ where: { storeId } });
    await fx.cleanup();
  });

  describe("invoice and credit note (AC-GST-01, 03)", () => {
    it("is made once by the payment, never by opening it, and holds the numbers of the order", async () => {
      const o = await open("MOCK");
      const file = () => invoiceFile(new Request("http://x.test"), { params: Promise.resolve({ storeId, orderId: o.id }) });
      expect((await file()).status).toBe(404);
      expect((await issueInvoiceAction(storeId, o.id)).error).toMatch(/paid/);
      await o.pay();
      const row = await o.row();
      expect(row).toMatchObject({ status: "CONFIRMED", paymentStatus: "PAID", paidAt: expect.any(Date) });
      expect(row.invoice).toMatchObject({ invoiceNumber: expect.stringMatching(/^INV\/\d\d-\d\d\/\d{5}$/), totalInPaise: 220500, igstInPaise: 10500, cgstInPaise: 0, type: "TAX_INVOICE" });
      expect(row.invoice!.invoiceNumber.length).toBeLessThanOrEqual(16);
      expect(row.invoice!.lines.map((l) => l.totalInPaise).sort()).toEqual([10500, 210000]);
      expect((await issueInvoiceAction(storeId, o.id)).message).toContain(row.invoice!.invoiceNumber);
      const pdf = Buffer.from(await (await file()).arrayBuffer()).toString("latin1");
      for (const text of ["TAX INVOICE", row.invoice!.invoiceNumber, "GSTIN: 29AAACP1234A1Z5", "Place of supply: Maharashtra \\(27\\)", "5208", "2,205.00", "Rupees Two Thousand Two Hundred Five Only", "reverse charge: No"]) expect(pdf).toContain(text);
    });

    it("numbers have no gaps and no repeats at the same moment", async () => {
      const orders = await Promise.all(Array.from({ length: 6 }, () => open("MOCK")));
      await Promise.all(orders.map((o) => o.pay()));
      const all = (await prisma.invoice.findMany({ where: { storeId }, select: { invoiceNumber: true } })).map((i) => Number(i.invoiceNumber.split("/")[2])).sort((a, b) => a - b);
      expect(all).toEqual(all.map((_, i) => i + 1));
    });

    it("refunds in parts give credit notes that add up to the invoice", async () => {
      const o = await paidOrder([{ price: 105000, quantity: 2 }, { price: 33333, quantity: 3 }]);
      const refund = (amountInPaise: number, items?: { orderItemId: string; quantity: number }[]) => processOrderRefundAction(storeId, o.id, { amountInPaise, items, reason: "Damaged", method: "GATEWAY", key: randomUUID() });
      expect(await refund(105000, [{ orderItemId: o.items[0], quantity: 1 }])).toMatchObject({ status: "PROCESSED" });
      expect(await refund(12345)).toMatchObject({ status: "PROCESSED" });
      const part = await o.row();
      expect(part.paymentStatus).toBe("PARTIALLY_REFUNDED");
      expect(part.creditNotes[0]).toMatchObject({ totalInPaise: 105000, igstInPaise: 5000, taxableInPaise: 100000, refundId: part.refunds[0].id });
      expect(await refund(o.total - 105000 - 12345)).toMatchObject({ status: "PROCESSED" });
      const row = await o.row();
      const sum = (key: "totalInPaise" | "igstInPaise" | "taxableInPaise") => row.creditNotes.reduce((s, c) => s + c[key], 0);
      expect([sum("totalInPaise"), sum("igstInPaise"), sum("taxableInPaise")]).toEqual([row.invoice!.totalInPaise, row.invoice!.igstInPaise, row.invoice!.taxableInPaise]);
      expect(row.items.map((i) => i.refundedInPaise)).toEqual(row.items.map((i) => i.priceInPaiseSnapshot * i.quantity));
      expect(row.paymentStatus).toBe("REFUNDED");
      const pdf = Buffer.from(await (await creditNotePdf(new Request("http://x.test"), { params: Promise.resolve({ storeId, creditNoteId: row.creditNotes[0].id }) })).arrayBuffer()).toString("latin1");
      for (const text of ["CREDIT NOTE", row.creditNotes[0].creditNoteNumber, row.invoice!.invoiceNumber, "1,050.00"]) expect(pdf).toContain(text);
    });

    it("the shopper gets the files only for the own order", async () => {
      const o = await paidOrder();
      const get = (query = "") => shopperInvoice(new Request(`http://x.test/i${query}`), { params: Promise.resolve({ subdomain: sub, orderId: o.id }) }).then((r) => r.status);
      expect([await get(), await get("?credit=other")]).toEqual([200, 404]);
      cookieJar.clear();
      expect(await get()).toBe(404);
    });
  });

  describe("parcels", () => {
    it("the order follows its parcels, in parts, and each step is in the timeline with its person (AC-ORD-01)", async () => {
      const o = await paidOrder([{ price: 105000, quantity: 2 }, { price: 21000, quantity: 1 }]);
      const first = await pack(o, [{ orderItemId: o.items[0], quantity: 1 }]);
      expect(await o.row()).toMatchObject({ status: "READY_TO_SHIP", fulfillmentStatus: "PARTIALLY_FULFILLED" });
      expect((await createOrderShipmentAction(storeId, o.id, { ...OWN, items: [{ orderItemId: o.items[0], quantity: 2 }] })).error).toMatch(/not packed yet/);
      const second = await pack(o);
      expect((await createOrderShipmentAction(storeId, o.id, OWN)).error).toMatch(/packed already/);
      await move(first, "PICKED_UP", "DELIVERED");
      expect(await o.row()).toMatchObject({ status: "SHIPPED", fulfillmentStatus: "IN_TRANSIT" });
      expect((await cancelOrderAction(storeId, o.id, { reason: "Too late", restock: true, refund: "FULL" })).error).toMatch(/already shipped/);
      await move(second, "PICKED_UP", "DELIVERED");
      const row = await o.row();
      expect(row).toMatchObject({ status: "DELIVERED", fulfillmentStatus: "DELIVERED" });
      expect((await move(second, "PICKED_UP")).error).toMatch(/not possible/);
      const steps = row.events.filter((e) => e.toStatus).map((e) => [e.toStatus, e.actorType]);
      expect(steps).toEqual([["PAID", "WEBHOOK"], ["CONFIRMED", "WEBHOOK"], ["READY_TO_SHIP", "STAFF"], ["SHIPPED", "STAFF"], ["DELIVERED", "STAFF"]]);
      expect(row.events.filter((e) => e.actorType === "STAFF").every((e) => e.actorUserId === fx.storeA.ownerId)).toBe(true);
    });

    it("two clicks at the same moment book one parcel, and unpaid orders cannot be shipped", async () => {
      const o = await paidOrder();
      const both = await Promise.all([createOrderShipmentAction(storeId, o.id, OWN), createOrderShipmentAction(storeId, o.id, OWN)]);
      expect(both.filter((r) => r.ok)).toHaveLength(1);
      expect((await o.row()).shipments).toHaveLength(1);
      expect((await createOrderShipmentAction(storeId, (await open("MOCK")).id, OWN)).error).toMatch(/confirmed/);
    });

    it("cash: one parcel, invoice when packed, cash counted at delivery, then paid out by the courier", async () => {
      const o = await open("COD");
      expect((await createOrderShipmentAction(storeId, o.id, { ...OWN, items: [{ orderItemId: o.items[0], quantity: 1 }] })).error).toMatch(/one parcel/);
      expect((await o.row()).invoice).toBeNull();
      expect(await createOrderShipmentAction(storeId, o.id, { provider: "MOCK" })).toMatchObject({ ok: true, awbNumber: expect.any(String) });
      const packed = await o.row();
      expect(packed.invoice).not.toBeNull();
      expect(packed.shipments[0]).toMatchObject({ provider: "MOCK", codAmountInPaise: 220500 });
      await move(packed.shipments[0].id, "PICKED_UP", "DELIVERED");
      expect(await o.row()).toMatchObject({ status: "DELIVERED", paymentStatus: "COD_COLLECTED", paidAt: expect.any(Date) });
      expect((await markCodRemittedAction(storeId, packed.shipments[0].id, "UTR123456")).ok).toBe(true);
    });

    it("tracking of an own parcel can be corrected until it arrives, by this store only, without a second email", async () => {
      const order = await open("COD");
      expect(await createOrderShipmentAction(storeId, order.id, { own: { courierName: "India Post", trackingNumber: "", trackingUrl: "" } })).toMatchObject({ ok: true });
      const parcel = await prisma.shipment.findFirstOrThrow({ where: { orderId: order.id } });
      await updateShipmentStatusAction(storeId, parcel.id, "PICKED_UP");
      const emails = () => prisma.notificationLog.count({ where: { orderId: order.id } });
      const before = await emails();
      const news = { courierName: "DTDC", trackingNumber: "D123", trackingUrl: "https://dtdc.test/D123" };
      expect(await editParcelTrackingAction(storeId, parcel.id, news)).toEqual({ ok: true });
      expect(await prisma.shipment.findUniqueOrThrow({ where: { id: parcel.id } })).toMatchObject({ courierName: "DTDC", awbNumber: "D123", trackingUrl: "https://dtdc.test/D123", status: "PICKED_UP" });
      expect(await prisma.orderEvent.findFirst({ where: { orderId: order.id, type: "TRACKING_EDITED" } })).toMatchObject({ actorUserId: session.id, isCustomerVisible: true, message: expect.stringContaining("D123") });
      expect(await emails()).toBe(before);
      expect(await editParcelTrackingAction(storeId, parcel.id, { ...news, trackingUrl: "javascript:alert(1)" })).toMatchObject({ ok: false });
      const owner = session.id;
      session.id = fx.storeB.ownerId;
      expect(await editParcelTrackingAction(fx.storeB.id, parcel.id, { ...news, trackingNumber: "X" })).toMatchObject({ ok: false, error: "Parcel not found." });
      session.id = owner;
      await updateShipmentStatusAction(storeId, parcel.id, "DELIVERED");
      expect(await editParcelTrackingAction(storeId, parcel.id, { ...news, trackingNumber: "X" })).toMatchObject({ ok: false });
    });

    it("cancelling the only parcel brings the order back to packing", async () => {
      const o = await paidOrder();
      await move(await pack(o), "CANCELLED");
      expect(await o.row()).toMatchObject({ status: "CONFIRMED", fulfillmentStatus: "UNFULFILLED" });
      await pack(o);
      expect((await o.row()).status).toBe("READY_TO_SHIP");
    });
  });

  describe("cancelling (AC-ORD-03)", () => {
    const cancel = (o: Opened, over: object = {}) => cancelOrderAction(storeId, o.id, { reason: "Customer called", restock: true, refund: "FULL", ...over });

    it("paid: stock, money and credit note", async () => {
      const o = await paidOrder();
      await pack(o);
      expect(await o.stock()).toEqual([8]);
      expect(await cancel(o)).toMatchObject({ ok: true, message: expect.stringContaining("sent back") });
      const row = await o.row();
      expect(row).toMatchObject({ status: "CANCELLED", paymentStatus: "REFUNDED", fulfillmentStatus: "UNFULFILLED", cancelReason: "Customer called", cancelledBy: "STAFF" });
      expect(row.shipments[0].status).toBe("CANCELLED");
      expect(row.creditNotes).toHaveLength(1);
      expect(row.creditNotes[0].totalInPaise).toBe(row.invoice!.totalInPaise);
      expect(await o.stock()).toEqual([10]);
      expect((await cancel(o)).ok).toBe(false);
    });

    it("paid, without refund and without restock: both stay open", async () => {
      const o = await paidOrder();
      expect(await cancel(o, { restock: false, refund: "NONE" })).toMatchObject({ ok: true, message: expect.stringContaining("still has to go back") });
      expect(await o.row()).toMatchObject({ paymentStatus: "PAID", creditNotes: [] });
      expect(await o.stock()).toEqual([8]);
    });

    it("unpaid online: the hold is free and no stock appears; the late payment is kept aside", async () => {
      const o = await open("MOCK");
      expect(await cancel(o)).toEqual({ ok: true, message: "Order cancelled." });
      expect(await o.stock()).toEqual([10]);
      expect(await o.pay()).toBe("SURPLUS");
      expect((await o.row()).status).toBe("CANCELLED");
    });

    it("cash that comes back: closed, restocked, invoice taken back without a refund", async () => {
      const o = await open("COD");
      const parcel = await pack(o);
      await move(parcel, "PICKED_UP", "RTO_INITIATED");
      expect(await o.row()).toMatchObject({ status: "SHIPPED", fulfillmentStatus: "RTO" });
      expect((await cancel(o)).ok).toBe(false);
      await move(parcel, "RTO_DELIVERED");
      expect((await cancel(o)).ok).toBe(true);
      const row = await o.row();
      expect(row).toMatchObject({ status: "CANCELLED", paymentStatus: "UNPAID", refunds: [] });
      expect(row.creditNotes).toMatchObject([{ refundId: null, totalInPaise: row.invoice!.totalInPaise }]);
      expect(await o.stock()).toEqual([10]);
      expect(await prisma.stockMovement.count({ where: { storeId, referenceId: o.id, reason: "RTO_RESTOCKED" } })).toBe(1);
    });

    it("the shopper can, until it is packed, and only when the store allows it", async () => {
      const mine = (o: Opened) => cancelMyOrderAction(sub, o.id, { reason: "Ordered by mistake" });
      const o = await paidOrder();
      const packed = await paidOrder();
      await pack(packed);
      expect((await mine(packed)).error).toMatch(/packed/);
      expect((await cancelMyOrderAction(sub, o.id, { reason: "nonsense" })).error).toMatch(/reason/);
      const jar = new Map(cookieJar);
      cookieJar.clear();
      expect((await mine(o)).error).toMatch(/find this order/);
      jar.forEach((v, k) => cookieJar.set(k, v));
      expect(await mine(o)).toMatchObject({ error: null, message: expect.stringContaining("money was sent back") });
      expect(await o.row()).toMatchObject({ status: "CANCELLED", cancelledBy: "CUSTOMER", paymentStatus: "REFUNDED" });
      await prisma.store.update({ where: { id: storeId }, data: { settings: { returns: { windowDays: 7, exchangeEnabled: true }, cancellation: { customerCanCancelUntil: "NEVER" } } } });
      expect((await mine(await paidOrder())).error).toMatch(/contact the store/);
      await prisma.store.update({ where: { id: storeId }, data: { settings: { returns: { windowDays: 7, exchangeEnabled: true } } } });
    });
  });

  describe("changing the status from the list", () => {
    const to = (o: Opened, step: string, seen: string, more: object = {}) => changeOrderStatusAction(storeId, o.id, { to: step, seen, ...more } as Parameters<typeof changeOrderStatusAction>[2]);

    it("goes through the real steps: parcel, invoice, cash, history and the page of the shopper follow", async () => {
      const o = await open("COD");
      expect(await to(o, "PROCESSING", "Confirmed")).toMatchObject({ ok: true });
      const processing = await o.row();
      expect(processing).toMatchObject({ status: "CONFIRMED", processingAt: expect.any(Date), paymentStatus: "COD_PENDING" });
      expect(processing.events.at(-1)).toMatchObject({ type: "PROCESSING_STARTED", actorUserId: session.id, isCustomerVisible: true });
      const shopper = await loadTracking(storeId, o.id);
      expect([shopper.status, shopper.path!.find((s) => s.state === "now")!.name]).toEqual(["Being prepared, pay on delivery", "Processing"]);
      expect((await to(o, "PROCESSING", "Processing")).error).toMatch(/cannot become/);

      expect(await to(o, "SHIPPED", "Processing", { own: { courierName: "DTDC", trackingNumber: "D9", trackingUrl: "" } })).toMatchObject({ ok: true });
      expect(await o.row()).toMatchObject({ status: "SHIPPED", fulfillmentStatus: "IN_TRANSIT", invoice: { lines: expect.any(Array) }, shipments: [{ courierName: "DTDC", awbNumber: "D9", status: "PICKED_UP" }] });
      expect(await to(o, "DELIVERED", "Shipped")).toMatchObject({ ok: true });
      expect(await o.row()).toMatchObject({ status: "DELIVERED", paymentStatus: "COD_COLLECTED" });
      expect((await loadTracking(storeId, o.id)).path!.map((s) => [s.state, s.at !== null])).toEqual([["done", true], ["done", false], ["done", true], ["done", true], ["done", true], ["done", true]]);
    });

    it("two people at once make one parcel, and a stale list changes nothing", async () => {
      const o = await paidOrder();
      const both = await Promise.all([to(o, "PACKED", "Confirmed"), to(o, "PACKED", "Confirmed")]);
      expect(both.filter((r) => r.ok)).toHaveLength(1);
      expect((await o.row()).shipments).toHaveLength(1);
      expect((await to(o, "CANCELLED", "Confirmed", { cancel: { reason: "Too late", restock: true, refund: "NONE" } })).error).toMatch(/Somebody else changed/);
      expect((await to(o, "CONFIRMED", "Packed")).error).toMatch(/cannot become/);
    });

    it("never confirms an unpaid online order, cancels only with a reason, and not for another store or role", async () => {
      const unpaid = await open("MOCK");
      expect((await to(unpaid, "CONFIRMED", "Waiting for payment")).ok).toBe(false);
      expect((await to(unpaid, "PACKED", "Waiting for payment")).ok).toBe(false);
      expect((await unpaid.row()).status).toBe("PENDING_PAYMENT");
      const o = await open("COD");
      expect((await to(o, "CANCELLED", "Confirmed")).error).toMatch(/why/);
      session.id = fx.storeB.ownerId;
      expect((await changeOrderStatusAction(fx.storeB.id, o.id, { to: "PROCESSING", seen: "Confirmed" })).error).toBe("Order not found.");
      await expect(changeOrderStatusAction(storeId, o.id, { to: "PROCESSING", seen: "Confirmed" })).rejects.toThrow("NEXT_NOT_FOUND");
      session.id = fx.storeA.ownerId;
      expect(await to(o, "CANCELLED", "Confirmed", { cancel: { reason: "Out of cloth", restock: true, refund: "NONE" } })).toMatchObject({ ok: true });
      expect(await o.row()).toMatchObject({ status: "CANCELLED", cancelReason: "Out of cloth" });
      expect(await o.stock()).toEqual([10]);
    });
  });

  describe("terms of the order and reports (ADR-047)", () => {
    const settings = (returns: object) => prisma.store.update({ where: { id: storeId }, data: { settings: { returns } } });
    const terms = (o: Opened, i: number, t: object) => prisma.orderItem.update({ where: { id: o.items[i] }, data: { returnTerms: t } });
    const photo = async () => (await prisma.mediaAsset.create({ data: { storeId, url: "/uploads/x.webp", folder: "returns" } })).id;
    afterAll(() => settings({ enabled: true, windowDays: 7, exchangeEnabled: true }));

    it("exchanges work without returns, and returns without exchanges", async () => {
      await settings({ enabled: false, exchangeEnabled: true, exchangeWindowDays: 5 });
      const o = await delivered();
      const one = [{ orderItemId: o.items[0], quantity: 1 }];
      expect((await ask(o, one)).error).toMatch(/does not take returns/);
      expect((await ask(o, one, { type: "EXCHANGE", note: "Size L" })).error).toBeNull();
      await settings({ enabled: true, exchangeEnabled: false });
      const p = await delivered();
      expect((await ask(p, [{ orderItemId: p.items[0], quantity: 1 }], { type: "EXCHANGE", note: "Size L" })).error).toMatch(/does not offer exchanges/);
      expect((await ask(p, [{ orderItemId: p.items[0], quantity: 1 }])).error).toBeNull();
      await settings({ enabled: false, exchangeEnabled: false });
      const q = await delivered();
      expect((await ask(q, [{ orderItemId: q.items[0], quantity: 1 }])).error).toMatch(/Nothing in this order/);
    });

    it("a product that cannot be returned stays so, and later settings do not change an order", async () => {
      await settings({ enabled: true, windowDays: 7 });
      const o = await delivered([{ price: 50000, quantity: 1 }, { price: 60000, quantity: 1 }]);
      await terms(o, 0, { returnDays: null, exchangeDays: null, problemDays: 7 });
      await terms(o, 1, { returnDays: 7, exchangeDays: null, problemDays: 7 });
      await settings({ enabled: false });
      const both = o.items.map((orderItemId) => ({ orderItemId, quantity: 1 }));
      expect((await ask(o, both)).error).toMatch(/Choose the items/);
      expect((await ask(o, [both[0]])).error).toMatch(/Choose the items/);
      expect((await ask(o, [both[1]])).error).toBeNull();
    });

    it("damaged items can be reported without returns; the merchant decides, and no money moves by itself", async () => {
      await settings({ enabled: false });
      const o = await delivered();
      const report = (over: object = {}) => reportProblemAction(sub, o.id, { items: [{ orderItemId: o.items[0], quantity: 1 }], kind: "DAMAGED", note: "Torn", photoMediaIds: [], ...over } as Parameters<typeof reportProblemAction>[2]);
      expect((await report()).error).toMatch(/add a photo/);
      const foreign = await prisma.mediaAsset.create({ data: { storeId: fx.storeB.id, url: "/x.webp", folder: "returns" } });
      expect((await report({ photoMediaIds: [foreign.id] })).error).toMatch(/could not be found/);
      expect((await report({ photoMediaIds: [await photo()] })).error).toBeNull();
      expect((await report({ items: [{ orderItemId: o.items[0], quantity: 2 }], photoMediaIds: [await photo()] })).error).toMatch(/Choose the items/);
      expect(await o.row()).toMatchObject({ status: "DELIVERED", refunds: [], returnRequests: [] });
      const stock = await o.stock();

      const { id } = await prisma.problemReport.findFirstOrThrow({ where: { orderId: o.id } });
      session.id = fx.storeB.ownerId;
      expect((await answerProblemReportAction(fx.storeB.id, id, { to: "ACCEPTED" })).error).toBe("Report not found.");
      session.id = fx.storeA.ownerId;
      expect((await answerProblemReportAction(storeId, id, { to: "REJECTED", note: "" })).error).toMatch(/reason/);
      expect((await answerProblemReportAction(storeId, id, { to: "RESOLVED", resolution: "REPLACEMENT" })).error).toMatch(/answered already/);
      expect(await answerProblemReportAction(storeId, id, { to: "ACCEPTED", note: "Sorry for that." })).toEqual({ ok: true });
      expect((await answerProblemReportAction(storeId, id, { to: "RESOLVED", resolution: "REFUND" })).error).toMatch(/no refund in this order/);
      expect(await answerProblemReportAction(storeId, id, { to: "RESOLVED", resolution: "REPLACEMENT", note: "On its way." })).toEqual({ ok: true });
      expect(await prisma.problemReport.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: "RESOLVED", resolution: "REPLACEMENT", merchantNote: "On its way.", handledByUserId: session.id });
      expect(await o.row()).toMatchObject({ status: "DELIVERED", paymentStatus: "PAID", refunds: [] });
      expect(await o.stock()).toEqual(stock);
      const mails = await prisma.notificationLog.findMany({ where: { orderId: o.id, eventType: { contains: "PROBLEM" } }, orderBy: { createdAt: "asc" } });
      expect(mails.map((m) => m.eventType).sort()).toEqual(["MERCHANT_PROBLEM_REPORTED", "PROBLEM_ANSWERED", "PROBLEM_ANSWERED", "PROBLEM_REPORTED"]);
      const last = (await renderStoreEmail(mails.filter((m) => m.eventType === "PROBLEM_ANSWERED").at(-1)!)) as { text?: string; html?: string };
      expect(`${last.text} ${last.html}`).toContain("On its way.");
    });

    it("the time for a report ends too, with the terms of the order", async () => {
      await settings({ enabled: false, problemDays: 2 });
      const o = await delivered();
      await prisma.shipment.updateMany({ where: { orderId: o.id }, data: { deliveredAt: new Date(Date.now() - 3 * 86_400_000) } });
      expect((await reportProblemAction(sub, o.id, { items: [{ orderItemId: o.items[0], quantity: 1 }], kind: "WRONG_ITEM", photoMediaIds: [await photo()] })).error).toMatch(/Nothing in this order can be reported/);
    });
  });

  describe("returns (AC-RET-01, 02)", () => {
    it("some pieces: rules, inspection, stock for the sellable one, refund by itself finishes it", async () => {
      const o = await delivered([{ price: 105000, quantity: 3 }, { price: 21000, quantity: 1 }]);
      const two = [{ orderItemId: o.items[0], quantity: 2 }];
      expect((await ask(o, [{ orderItemId: o.items[0], quantity: 4 }])).error).toMatch(/how many/);
      expect((await ask(o, two, { reason: "Damaged or defective" })).error).toMatch(/photo/);
      expect((await ask(o, two, { reason: "Damaged or defective", photoMediaIds: ["someone-elses"] })).error).toMatch(/photo could not be found/);
      expect(await ask(o, two)).toMatchObject({ error: null });
      expect((await ask(o, two)).error).toMatch(/how many/); // one piece is left
      const id = (await o.row()).returnRequests[0].id;
      expect(await o.row()).toMatchObject({ status: "RETURN_REQUESTED", returnRequests: [{ status: "REQUESTED", refundAmountInPaise: 210000 }] });
      expect((await updateReturnRequestAction(storeId, id, { to: "RECEIVED" })).error).toMatch(/not possible/);
      expect((await updateReturnRequestAction(storeId, id, { to: "REJECTED" })).error).toMatch(/reason/);
      expect((await refundReturnAction(storeId, id, { amountInPaise: 210000 })).error).toMatch(/received first/);
      await updateReturnRequestAction(storeId, id, { to: "APPROVED", note: "Send it to the shop." });
      expect((await updateReturnRequestAction(storeId, id, { to: "RECEIVED", sellable: [{ orderItemId: o.items[0], quantity: 3 }] })).error).toMatch(/sellable/);
      expect((await updateReturnRequestAction(storeId, id, { to: "RECEIVED", sellable: [{ orderItemId: o.items[0], quantity: 1 }] })).ok).toBe(true);
      expect(await o.stock()).toEqual([8, 9]); // 10 - 3 + 1
      expect((await updateReturnRequestAction(storeId, id, { to: "REJECTED", note: "Used" })).error).toMatch(/back in stock/);
      expect(await refundReturnAction(storeId, id, { amountInPaise: 210000 })).toMatchObject({ ok: true });
      const row = await o.row();
      expect(row).toMatchObject({ status: "DELIVERED", paymentStatus: "PARTIALLY_REFUNDED", returnRequests: [{ status: "REFUNDED", resolvedAt: expect.any(Date) }] });
      expect(row.creditNotes).toMatchObject([{ totalInPaise: 210000, igstInPaise: 10000 }]);
      expect((await refundReturnAction(storeId, id, { amountInPaise: 100 })).ok).toBe(false);
    });

    it("everything back closes the order as returned; cash needs a bank reference", async () => {
      const o = await open("COD");
      await move(await pack(o), "PICKED_UP", "DELIVERED");
      expect((await ask(o, [{ orderItemId: o.items[0], quantity: 2 }])).error).toBeNull();
      const id = (await o.row()).returnRequests[0].id;
      for (const to of ["APPROVED", "PICKUP_SCHEDULED", "RECEIVED"] as const) expect((await updateReturnRequestAction(storeId, id, { to })).ok).toBe(true);
      expect((await refundReturnAction(storeId, id, { amountInPaise: 210000 })).error).toMatch(/reference/);
      expect((await refundReturnAction(storeId, id, { amountInPaise: 210000, manualReference: "UTR77" })).ok).toBe(true);
      expect(await o.row()).toMatchObject({ status: "RETURNED", fulfillmentStatus: "RETURNED", refunds: [{ method: "MANUAL", manualReference: "UTR77", returnRequestId: id }] });
      expect(await o.stock()).toEqual([8]); // nothing was marked sellable
    });

    it("not after the days of the store, and declined pieces can be asked for again", async () => {
      const o = await delivered();
      const all = [{ orderItemId: o.items[0], quantity: 2 }];
      await ask(o, all);
      const id = (await o.row()).returnRequests[0].id;
      expect((await updateReturnRequestAction(storeId, id, { to: "REJECTED", note: "Please send a photo" })).ok).toBe(true);
      expect((await o.row()).status).toBe("DELIVERED");
      await prisma.shipment.updateMany({ where: { orderId: o.id }, data: { deliveredAt: new Date(Date.now() - 8 * 86_400_000) } });
      expect((await ask(o, all)).error).toMatch(/ended on/);
      await prisma.shipment.updateMany({ where: { orderId: o.id }, data: { deliveredAt: new Date(Date.now() - 6 * 86_400_000) } });
      expect((await ask(o, all)).error).toBeNull();
    });

    it("an exchange ends without money, and another store can do nothing here", async () => {
      const o = await delivered();
      expect((await ask(o, [{ orderItemId: o.items[0], quantity: 1 }], { type: "EXCHANGE" })).error).toMatch(/size or colour/);
      expect((await ask(o, [{ orderItemId: o.items[0], quantity: 1 }], { type: "EXCHANGE", note: "Size L" })).error).toBeNull();
      const id = (await o.row()).returnRequests[0].id;
      session.id = fx.storeB.ownerId;
      expect((await updateReturnRequestAction(fx.storeB.id, id, { to: "APPROVED" })).error).toMatch(/not found/);
      expect((await cancelOrderAction(fx.storeB.id, o.id, { reason: "Not mine", restock: true, refund: "FULL" })).ok).toBe(false);
      expect((await createOrderShipmentAction(fx.storeB.id, o.id, OWN)).ok).toBe(false);
      session.id = fx.storeA.ownerId;
      expect((await resolveExchangeAction(storeId, id)).error).toMatch(/received first/);
      await updateReturnRequestAction(storeId, id, { to: "APPROVED" });
      await updateReturnRequestAction(storeId, id, { to: "RECEIVED" });
      expect((await resolveExchangeAction(storeId, id)).ok).toBe(true);
      expect(await o.row()).toMatchObject({ status: "DELIVERED", refunds: [], paymentStatus: "PAID" });
    });

    it("photos: only for the own order and only real pictures", async () => {
      const o = await delivered();
      const send = (bytes: Buffer) => {
        const body = new FormData();
        body.set("file", new File([new Uint8Array(bytes)], "x.png", { type: "image/png" }));
        return returnPhoto(new Request("http://x.test", { method: "POST", body }), { params: Promise.resolve({ subdomain: sub, orderId: o.id }) });
      };
      expect((await send(Buffer.from("<script>"))).status).toBe(400);
      const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADklEQVQImWP4DwYMEAoAU7oL9W/sIDEAAAAASUVORK5CYII=", "base64");
      const sent = await send(png);
      expect(sent.status).toBe(201);
      const { mediaId } = (await sent.json()) as { mediaId: string };
      expect((await ask(o, [{ orderItemId: o.items[0], quantity: 1 }], { reason: "Damaged or defective", photoMediaIds: [mediaId] })).error).toBeNull();
      expect((await o.row()).returnRequests[0].photos).toEqual([mediaId]);
      cookieJar.clear();
      expect((await send(png)).status).toBe(404);
    });
  });

  describe("daily work", () => {
    it("manual orders: several products, discount, reference, and pay later", async () => {
      const [a, b] = await Promise.all([1, 2].map((i) => prisma.product.create({ data: { storeId, name: `=Manual ${i}`, slug: `man${i}`, description: "d", priceInPaise: 105000 * i, inventory: 5, gstRatePercent: 5 } })));
      await prisma.$transaction((tx) => recordOpeningStockTx(tx, storeId, [a.id, b.id]));
      const PERSON = { source: "WHATSAPP", customerName: "=Formula", customerEmail: "wa@flow.test", customerPhone: "9876543210", addressLine: "22 MG Road", city: "Bengaluru", state: "Karnataka", pincode: "560001" };
      const make = (more: Record<string, string>) => createManualOrderAction(storeId, NONE, form({ ...PERSON, lines: JSON.stringify([{ productId: a.id, quantity: 1 }, { productId: b.id, quantity: 1 }, { productId: a.id, quantity: 1 }]), ...more })).then((r) => `error: ${r.error}`, (e: Error) => e.message);
      expect(await make({ payment: "PAID" })).toMatch(/reference/);
      expect(await make({ lines: JSON.stringify([{ productId: a.id, quantity: 6 }]) })).toMatch(/only 5/);
      expect(await make({ lines: "[]" })).toMatch(/at least one/);
      expect(await make({ discountRupees: "9999" })).toMatch(/higher/);
      const paid = await make({ payment: "PAID", paymentReference: "UPI 9", discountRupees: "420", shippingRupees: "0" });
      const row = await prisma.order.findUniqueOrThrow({ where: { id: paid.split("/").pop()! }, include: { items: true, invoice: true, payments: true } });
      expect(row).toMatchObject({ status: "CONFIRMED", paymentStatus: "PAID", totalInPaise: 378000, discountInPaise: 42000, taxInPaise: 18000, payments: [{ providerPaymentId: "UPI 9" }], invoice: { cgstInPaise: 9000, sgstInPaise: 9000 } });
      expect(row.items).toHaveLength(2);
      const later = (await make({ payment: "LATER", lines: JSON.stringify([{ productId: b.id, quantity: 1 }]) })).split("/").pop()!;
      expect((await recordPaymentAction(storeId, later)).message).toMatch(/reference/);
      expect((await recordPaymentAction(storeId, later, "NEFT 12")).ok).toBe(true);
      expect((await recordPaymentAction(storeId, later, "NEFT 12")).ok).toBe(false);
      expect(await prisma.order.findUniqueOrThrow({ where: { id: later }, include: { invoice: true } })).toMatchObject({ paymentStatus: "PAID", invoice: { totalInPaise: 210000 } });
    });

    it("the address changes until packing, the invoice keeps the old one, and never into another state", async () => {
      const o = await paidOrder();
      const contact = { customerName: "Asha Rao", customerEmail: "asha@flow.test", customerPhone: "9800000002", addressLine: "99 New Street", city: "Mumbai", state: "Maharashtra", pincode: "400001" };
      expect((await editOrderContactAction(storeId, o.id, { ...contact, state: "Karnataka" })).error).toMatch(/invoice/);
      expect((await editOrderContactAction(storeId, o.id, contact)).ok).toBe(true);
      const row = await o.row();
      expect(row).toMatchObject({ customerName: "Asha Rao", shippingAddress: { addressLine: "99 New Street" }, billingAddress: { addressLine: "12 Hill Road", recipientName: "Asha" } });
      expect(row.events.find((e) => e.type === "ORDER_EDITED")).toMatchObject({ isCustomerVisible: false, metadata: { before: { addressLine: "12 Hill Road" } } });
      await pack(o);
      expect((await editOrderContactAction(storeId, o.id, contact)).error).toMatch(/before the order is packed/);
    });

    it("missing stock: the paid order waits, and confirming works after restocking, also for several", async () => {
      const o = await open("MOCK", [{ price: 105000, quantity: 2, stock: 1 }], { stock: false });
      await o.pay();
      expect((await o.row()).status).toBe("PAID");
      expect((await confirmOrderAction(storeId, o.id)).error).toMatch(/not enough stock/);
      expect((await o.row()).events.filter((e) => e.type === "STOCK_SHORTFALL")).toHaveLength(1);
      const { id: productId } = await prisma.product.findFirstOrThrow({ where: { storeId, slug: `o${n}-0` } });
      await prisma.$transaction((tx) => moveStockTx(tx, { storeId, productId, delta: 1, reason: "MANUAL_ADJUSTMENT" }));
      const waiting = await open("MOCK");
      expect((await bulkConfirmOrdersAction(storeId, [o.id, waiting.id])).message).toMatch(/^1 confirmed\. Not confirmed: OF-.*online payment/);
      expect((await o.row()).status).toBe("CONFIRMED");
    });

    it("lookup says the same for every miss and shows no address; the full page needs the link (SF-TRK)", async () => {
      const o = await paidOrder();
      const { orderNumber } = await o.row();
      const look = (more: Record<string, string>) => lookupOrderAction(sub, NONE, form({ orderNumber, contact: "98000 00001", ...more }));
      cookieJar.clear();
      const misses = [await look({ contact: "9111111111" }), await look({ orderNumber: "NOPE" })];
      expect(misses).toEqual([{ error: "We couldn't find an order with those details." }, { error: "We couldn't find an order with those details." }]);
      const found = await look({ orderNumber: orderNumber.toLowerCase() });
      expect(found.view).toMatchObject({ status: "Order confirmed", items: [{ quantity: 2 }] });
      expect(JSON.stringify(found)).not.toMatch(/Hill Road|asha@|9800000001|2205/);
      expect((await cancelMyOrderAction(sub, o.id, { reason: "Other" })).error).toMatch(/find this order/);
      expect((await look({ contact: "ASHA@flow.test", intent: "link" })).message).toBe("We've sent a private link to a***@flow.test.");
      expect(await prisma.notificationLog.findFirst({ where: { storeId, eventType: "SHOPPER_ORDER_LINK" } })).toMatchObject({ recipient: "asha@flow.test" });
      for (let i = 0; i < 3; i += 1) await look({ contact: "9111111111" });
      expect((await look({})).error).toMatch(/Too many/);
    });

    it("notes for the customer are shown, notes for the team are not; buy again fills the bag", async () => {
      const o = await paidOrder();
      await addOrderNoteAction(storeId, o.id, "Fragile customer");
      await addOrderNoteAction(storeId, o.id, "We add a gift", true);
      const { view } = await lookupOrderAction(sub, NONE, form({ orderNumber: (await o.row()).orderNumber, contact: "asha@flow.test" }));
      expect(view!.steps.map((s) => s.message)).toContain("We add a gift");
      expect(JSON.stringify(view)).not.toContain("Fragile");
      await expect(buyAgainAction(sub, o.id)).rejects.toThrow(/cart$/);
      expect(await getGuestCart(storeId)).toMatchObject([{ quantity: 2 }]);
      await prisma.product.updateMany({ where: { storeId, slug: `o${n}-0` }, data: { status: "ARCHIVED", isActive: false } });
      expect((await buyAgainAction(sub, o.id)).error).toMatch(/no longer available/);
    });

    it("the export has every order or every item, and safe cells; the GST report needs a period (AC-ORD-04)", async () => {
      const get = async (query: string) => (await (await exportOrders(new Request(`http://x.test/e?${query}`), { params: Promise.resolve({ storeId }) })).text()).trim().split("\n");
      const [orders, items] = [await prisma.order.count({ where: { storeId } }), await prisma.orderItem.count({ where: { order: { storeId } } })];
      expect([(await get("")).length - 1, (await get("rows=items")).length - 1]).toEqual([orders, items]);
      expect((await get("q=wa@flow.test")).slice(1).every((l) => l.includes("'=Formula"))).toBe(true);
      expect((await get("tab=needs_refund")).length - 1).toBe(2);
      expect((await get("status=nonsense&from=2001-01-01&to=2001-01-02"))).toHaveLength(1);
      const report = (query: string) => gstReport(new Request(`http://x.test/r?${query}`), { params: Promise.resolve({ storeId }) });
      expect((await report("")).status).toBe(400);
      const day = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Kolkata" });
      const rows = (await (await report(`from=${day}&to=${day}`)).text()).trim().split("\n").slice(1).map((l) => l.split(","));
      const invoices = await prisma.invoice.aggregate({ where: { storeId }, _sum: { taxableInPaise: true } });
      const notes = await prisma.creditNote.aggregate({ where: { storeId }, _sum: { taxableInPaise: true } });
      expect(Math.round(rows.reduce((s, r) => s + Number(r[8]) * 100, 0))).toBe(invoices._sum.taxableInPaise! - notes._sum.taxableInPaise!);
      expect(rows.some((r) => r[0] === "Credit note" && r[3].startsWith("INV/") && Number(r[8]) < 0)).toBe(true);
      session.id = fx.storeB.ownerId;
      await expect(exportOrders(new Request("http://x.test/e"), { params: Promise.resolve({ storeId }) })).rejects.toThrow();
    });
  });
});
