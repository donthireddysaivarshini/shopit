import { describe, expect, it } from "vitest";
import { derivePaymentStatus, type PaymentFacts } from "@/lib/orders/payment-status";

type P = PaymentFacts["payments"][number];
const pay = (status: string, over: Partial<P> = {}): P => ({ status, amountInPaise: 1000, isSurplus: false, provider: "RAZORPAY", providerOrderId: "order_1", refunds: [], ...over });
const refund = (status: string, amountInPaise: number) => ({ status, amountInPaise });
const online = (payments: P[], orderStatus = "CONFIRMED") => derivePaymentStatus({ orderStatus, paymentMethod: "RAZORPAY", payments });
const cod = (payments: P[], orderStatus = "CONFIRMED") => derivePaymentStatus({ orderStatus, paymentMethod: "COD", payments });

describe("Payment status of an order (PO-STAT-03, §2.4)", () => {
  it.each([
    ["nothing tried", [], "UNPAID"],
    ["row without a gateway order", [pay("INITIATED", { providerOrderId: null })], "UNPAID"],
    ["shopper is paying", [pay("PENDING")], "PENDING"],
    ["failed, trying again", [pay("FAILED"), pay("PENDING")], "PENDING"],
    ["all failed", [pay("FAILED"), pay("FAILED")], "FAILED"],
    ["second try worked", [pay("FAILED"), pay("SUCCESS")], "PAID"],
    ["refund only asked for", [pay("SUCCESS", { refunds: [refund("PENDING", 1000)] })], "PAID"],
    ["refund refused", [pay("SUCCESS", { refunds: [refund("FAILED", 1000)] })], "PAID"],
    ["part refunded", [pay("SUCCESS", { refunds: [refund("PROCESSED", 400), refund("FAILED", 600)] })], "PARTIALLY_REFUNDED"],
    ["refunded in two parts", [pay("SUCCESS", { refunds: [refund("PROCESSED", 400), refund("PROCESSED", 600)] })], "REFUNDED"],
    ["paid twice, the second given back", [pay("SUCCESS"), pay("SUCCESS", { isSurplus: true, refunds: [refund("PROCESSED", 1000)] })], "PAID"],
  ])("%s", (_name, payments, expected) => expect(online(payments)).toBe(expected));

  it("cash on delivery", () => {
    const cash = (status: string) => pay(status, { provider: "COD", providerOrderId: null });
    expect([cod([cash("PENDING")]), cod([cash("SUCCESS")]), cod([cash("PENDING")], "CANCELLED")]).toEqual(["COD_PENDING", "COD_COLLECTED", "UNPAID"]);
  });
});
