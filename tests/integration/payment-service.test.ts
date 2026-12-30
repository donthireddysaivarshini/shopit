import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { reserveOrDeductStockTx } from "@/lib/inventory";
import { GatewayAuthError, GatewayRejectedError } from "@/lib/payments/http";
import { PhonePeV2PaymentProvider } from "@/lib/payments/phonepe-v2";
import { RazorpayPaymentProvider } from "@/lib/payments/razorpay";
import { applyPaymentResult } from "@/lib/payments/service";
import type { GatewayStatusResult } from "@/lib/payments/types";
import { createTwoStoreFixture, type TwoStoreFixture } from "../fixtures/two-stores";

/** Phase 9: AC-PAY-01, 02, 04, 05 (service part) and the calls to the providers. */
describe("Payment service", () => {
  let fx: TwoStoreFixture;
  let storeId: string;
  let n = 0;
  const paid = (over: Partial<GatewayStatusResult> = {}): GatewayStatusResult => ({ status: "COMPLETED", amountInPaise: 50000, currency: "INR", providerPaymentId: `pay_${n}`, method: "upi", ...over });

  async function open(stock = 5) {
    n += 1;
    const product = await prisma.product.create({ data: { storeId, name: `S${n}`, slug: `s${n}`, description: "d", priceInPaise: 50000, inventory: stock } });
    const order = await prisma.order.create({
      data: {
        storeId, orderNumber: `PS-${Date.now()}-${n}`, paymentMethod: "RAZORPAY", customerName: "A", customerEmail: "a@pay.test", customerPhone: "+919800000001", shippingAddress: {}, subtotalInPaise: 50000, totalInPaise: 50000,
        items: { create: { productId: product.id, productNameSnapshot: "S", priceInPaiseSnapshot: 50000, quantity: 1 } },
        payments: { create: { storeId, purpose: "STOREFRONT_ORDER", provider: "RAZORPAY", status: "PENDING", amountInPaise: 50000, merchantTransactionId: `mt_${Date.now()}_${n}`, providerOrderId: `order_${n}` } },
      },
      include: { payments: true },
    });
    await prisma.$transaction((tx) => reserveOrDeductStockTx(tx, { storeId, orderId: order.id, lines: [{ productId: product.id, quantity: 1 }], immediateDeduct: false }));
    const state = async () => {
      const o = await prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: { events: { orderBy: { createdAt: "asc" } }, payments: { orderBy: { createdAt: "asc" } } } });
      return { status: o.status, paymentStatus: o.paymentStatus, stock: (await prisma.product.findUniqueOrThrow({ where: { id: product.id } })).inventory, events: o.events.map((e) => e.type), payments: o.payments };
    };
    return { orderId: order.id, productId: product.id, paymentId: order.payments[0].id, state };
  }

  beforeAll(async () => {
    fx = await createTwoStoreFixture("pays");
    storeId = fx.storeA.id;
  });
  afterEach(() => vi.unstubAllGlobals());
  afterAll(async () => {
    await prisma.order.deleteMany({ where: { storeId } });
    await fx.cleanup();
  });

  it("ten equal answers at the same moment confirm the order and take the stock once", async () => {
    const o = await open();
    const outcomes = await Promise.all(Array.from({ length: 10 }, (_, i) => applyPaymentResult(o.paymentId, paid(), i % 2 ? "WEBHOOK" : "BROWSER")));
    expect(outcomes.filter((x) => x === "CONFIRMED")).toHaveLength(1);
    expect(outcomes.filter((x) => x === "UNCHANGED")).toHaveLength(9);
    const s = await o.state();
    expect(s).toMatchObject({ status: "CONFIRMED", paymentStatus: "PAID", stock: 4, events: ["PAYMENT_CONFIRMED", "STATUS_CHANGED", "INVOICE_ISSUED"] });
    expect(s.payments[0]).toMatchObject({ status: "SUCCESS", method: "upi", isSurplus: false });
  });

  it.each([
    ["less money", { amountInPaise: 100 }], ["more money", { amountInPaise: 50001 }], ["no amount", { amountInPaise: undefined }], ["dollars", { currency: "USD" }], ["no currency", { currency: undefined }],
  ])("does not confirm %s, and writes it down once", async (_name, over) => {
    const o = await open();
    expect(await applyPaymentResult(o.paymentId, paid(over), "WEBHOOK")).toBe("MISMATCH");
    expect(await applyPaymentResult(o.paymentId, paid(over), "CHECK")).toBe("MISMATCH");
    expect(await o.state()).toMatchObject({ status: "PENDING_PAYMENT", stock: 5, events: ["PAYMENT_MISMATCH"] });
  });

  it("a failed try keeps the order and its stock, and a later success of the same try still counts", async () => {
    const o = await open(1);
    expect(await applyPaymentResult(o.paymentId, { status: "FAILED", failureCode: "BAD_REQUEST_ERROR" }, "WEBHOOK")).toBe("FAILED");
    expect(await o.state()).toMatchObject({ status: "PENDING_PAYMENT", paymentStatus: "FAILED", stock: 1 });
    expect(await prisma.stockReservation.count({ where: { orderId: o.orderId, status: "ACTIVE" } })).toBe(1);
    expect(await applyPaymentResult(o.paymentId, { status: "PENDING" }, "CHECK")).toBe("PENDING");
    expect((await o.state()).payments[0].status).toBe("FAILED");
    expect(await applyPaymentResult(o.paymentId, paid(), "CHECK")).toBe("CONFIRMED");
    expect(await o.state()).toMatchObject({ status: "CONFIRMED", paymentStatus: "PAID", stock: 0 });
  });

  it("money for a closed order, or a second payment, is kept as surplus and changes nothing else", async () => {
    const closed = await open();
    await prisma.order.update({ where: { id: closed.orderId }, data: { status: "CANCELLED" } });
    expect(await applyPaymentResult(closed.paymentId, paid(), "WEBHOOK")).toBe("SURPLUS");
    expect(await closed.state()).toMatchObject({ status: "CANCELLED", paymentStatus: "UNPAID", stock: 5, events: ["LATE_PAYMENT_RECEIVED"] });

    const twice = await open();
    const second = await prisma.payment.create({ data: { storeId, orderId: twice.orderId, purpose: "STOREFRONT_ORDER", provider: "RAZORPAY", status: "PENDING", amountInPaise: 50000, merchantTransactionId: `mt2_${Date.now()}`, providerOrderId: "order_x" } });
    const both = await Promise.all([applyPaymentResult(twice.paymentId, paid(), "WEBHOOK"), applyPaymentResult(second.id, paid({ providerPaymentId: "pay_x" }), "BROWSER")]);
    expect(both.sort()).toEqual(["CONFIRMED", "SURPLUS"]);
    expect(await twice.state()).toMatchObject({ status: "CONFIRMED", paymentStatus: "PAID", stock: 4 });
  });

  it("paid without enough stock waits for the merchant", async () => {
    const o = await open(1);
    await prisma.stockReservation.updateMany({ where: { orderId: o.orderId }, data: { status: "RELEASED" } });
    await prisma.product.update({ where: { id: o.productId }, data: { inventory: 0 } });
    expect(await applyPaymentResult(o.paymentId, paid(), "CHECK")).toBe("CONFIRMED");
    expect(await o.state()).toMatchObject({ status: "PAID", paymentStatus: "PAID", events: ["PAYMENT_CONFIRMED", "STOCK_SHORTFALL", "INVOICE_ISSUED"] });
  });

  const answer = (...answers: [number, unknown][]) => {
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      const [status, body] = answers[Math.min(calls.length, answers.length) - 1];
      return new Response(JSON.stringify(body), { status });
    }));
    return calls;
  };

  it("Razorpay: reads the tries of an order, and refunds with the documented key", async () => {
    const razorpay = new RazorpayPaymentProvider({ keyId: "rzp_test_1", keySecret: "s" });
    const ask = () => razorpay.fetchStatus({ merchantTransactionId: "mt", providerOrderId: "order_1" });
    const item = (id: string, status: string) => ({ id, status, amount: 50000, currency: "INR", method: "upi" });
    const calls = answer([200, { items: [item("p1", "failed"), item("p2", "captured")] }], [200, { items: [item("p1", "failed"), item("p2", "authorized")] }], [200, { items: [item("p1", "failed")] }], [200, { items: [] }], [401, {}], [500, {}]);
    expect(await ask()).toMatchObject({ status: "COMPLETED", providerPaymentId: "p2", amountInPaise: 50000, currency: "INR" });
    expect([(await ask()).status, (await ask()).status, (await ask()).status]).toEqual(["PENDING", "FAILED", "PENDING"]);
    await expect(ask()).rejects.toBeInstanceOf(GatewayAuthError);
    await expect(ask()).rejects.not.toBeInstanceOf(GatewayRejectedError);
    expect(calls[0].url).toBe("https://api.razorpay.com/v1/orders/order_1/payments");

    const [refund] = [answer([200, { id: "rfnd_1", status: "pending" }])];
    expect(await razorpay.refund({ providerPaymentId: "pay_1", merchantTransactionId: "mt", amountInPaise: 100, idempotencyKey: "rfnd_key_123" })).toMatchObject({ providerRefundId: "rfnd_1", status: "PENDING" });
    expect(refund[0].url).toBe("https://api.razorpay.com/v1/payments/pay_1/refund");
    expect((refund[0].init.headers as Record<string, string>)["X-Refund-Idempotency"]).toBe("rfnd_key_123");
    expect(razorpay.verifyBrowserReturn({ ourProviderOrderId: "order_1", paymentId: "pay_1", signature: "0".repeat(64) })).toBe(false);
  });

  it("PhonePe: one login for several calls, the time limit, and refunds by our own order id", async () => {
    const phonepe = new PhonePeV2PaymentProvider({ clientId: `c${Date.now()}`, clientSecret: "s", clientVersion: "1", environment: "SANDBOX" });
    const calls = answer([200, { access_token: "t", expires_at: Math.floor(Date.now() / 1000) + 3600 }], [200, { orderId: "OMO1", redirectUrl: "https://pay.test" }], [200, { state: "COMPLETED", amount: "50000", paymentDetails: [{ transactionId: "T1", paymentMode: "UPI_QR" }] }], [200, { refundId: "R1", state: "PENDING" }], [200, { refundId: "R1", state: "COMPLETED" }]);
    await phonepe.createOrder({ storeId, orderId: "o", merchantTransactionId: "mt_1", amountInPaise: 50000, customerName: "", customerEmail: "", customerPhone: "", redirectUrl: "https://x.test", callbackUrl: "", expiresInSeconds: 60 });
    expect(JSON.parse(String(calls[1].init.body))).toMatchObject({ merchantOrderId: "mt_1", expireAfter: 300 });
    expect(await phonepe.fetchStatus({ merchantTransactionId: "mt_1" })).toMatchObject({ status: "COMPLETED", amountInPaise: 50000, currency: "INR", method: "upi", providerPaymentId: "T1" });
    expect((await phonepe.refund({ providerPaymentId: "T1", merchantTransactionId: "mt_1", amountInPaise: 100, idempotencyKey: "rk_1" })).status).toBe("PENDING");
    expect(JSON.parse(String(calls[3].init.body))).toEqual({ merchantRefundId: "rk_1", originalMerchantOrderId: "mt_1", amount: 100 });
    expect((await phonepe.fetchRefund({ idempotencyKey: "rk_1" })).status).toBe("PROCESSED");
    expect(calls.filter((c) => c.url.endsWith("/oauth/token"))).toHaveLength(1);
  });
});
