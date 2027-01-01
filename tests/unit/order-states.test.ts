import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { termsFor, termsOf, termsText } from "@/lib/orders/return-terms";
import { readReturnSettings } from "@/lib/store-settings";
import { allocateRefund, itemsValue, piecesValue, type RefundableLine } from "@/lib/orders/refund-lines";
import { canTransitionOrderStatus, canTransitionReturn, canTransitionShipmentStatus, deriveFulfillment, merchantNextStep, merchantStatus, orderPath, possibleSteps, shopperStatus, statusFromShipments } from "@/lib/orders/states";

const STATUSES = ["PENDING_PAYMENT", "PAID", "CONFIRMED", "READY_TO_SHIP", "SHIPPED", "FULFILLED", "DELIVERED", "RETURN_REQUESTED", "RETURNED", "REFUNDED", "CANCELLED", "FAILED"];

describe("Order states (AC-ORD-02)", () => {
  it("nothing leads to the retired values, and closed orders stay closed", () => {
    for (const from of STATUSES) for (const to of ["FULFILLED", "REFUNDED", "PENDING_PAYMENT"]) expect(canTransitionOrderStatus(from, to)).toBe(false);
    for (const from of ["RETURNED", "CANCELLED", "FAILED"]) for (const to of STATUSES) expect(canTransitionOrderStatus(from, to)).toBe(false);
    expect([canTransitionOrderStatus("PAID", "SHIPPED"), canTransitionOrderStatus("SHIPPED", "RETURN_REQUESTED"), canTransitionOrderStatus("nonsense", "PAID")]).toEqual([false, false, false]);
    expect([canTransitionReturn("REQUESTED", "RECEIVED"), canTransitionReturn("APPROVED", "REFUNDED"), canTransitionReturn("RECEIVED", "REFUNDED")]).toEqual([false, false, true]);
    expect([canTransitionShipmentStatus("DELIVERED", "IN_TRANSIT"), canTransitionShipmentStatus("PICKED_UP", "CANCELLED"), canTransitionShipmentStatus("BOOKED", "DELIVERED")]).toEqual([false, false, true]);
  });

  it("no code writes Order.status outside the order service", () => {
    const files = readdirSync("src", { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f) && !f.includes("generated"));
    const writers = files.filter((f) => [...readFileSync(`src/${f}`, "utf8").matchAll(/\.order\.(?:update|updateMany|upsert)\(([\s\S]*?)\}\s*\);/g)].some(([, call]) => /data:\s*\{[^]*?\b(status|fulfillmentStatus):/.test(call) || /data:\s*\{\s*\.\.\./.test(call)));
    expect(writers.map((f) => f.replaceAll("\\", "/"))).toEqual(["lib/orders/service.ts"]);
  });

  const items = [{ id: "a", quantity: 2, returnedQuantity: 0 }, { id: "b", quantity: 1, returnedQuantity: 0 }];
  const parcel = (status: string, a: number, b: number) => ({ status, items: [{ orderItemId: "a", quantity: a }, { orderItemId: "b", quantity: b }] });
  it.each([
    [[], "UNFULFILLED", "CONFIRMED"], [[parcel("CANCELLED", 2, 1)], "UNFULFILLED", "CONFIRMED"], [[parcel("BOOKED", 1, 0)], "PARTIALLY_FULFILLED", "READY_TO_SHIP"], [[parcel("BOOKED", 2, 1)], "FULFILLED", "READY_TO_SHIP"],
    [[parcel("PICKED_UP", 1, 0)], "PARTIALLY_FULFILLED", "SHIPPED"], [[parcel("PICKED_UP", 1, 0), parcel("BOOKED", 1, 1)], "IN_TRANSIT", "SHIPPED"], [[parcel("DELIVERED", 1, 1), parcel("IN_TRANSIT", 1, 0)], "IN_TRANSIT", "SHIPPED"],
    [[parcel("DELIVERED", 1, 1), parcel("DELIVERED", 1, 0)], "DELIVERED", "DELIVERED"], [[parcel("RTO_INITIATED", 2, 1)], "RTO", "SHIPPED"], [[parcel("RTO_DELIVERED", 2, 1), parcel("DELIVERED", 2, 1)], "DELIVERED", "DELIVERED"], [[parcel("LOST", 2, 1), parcel("BOOKED", 2, 1)], "FULFILLED", "SHIPPED"],
  ])("parcels %j mean %s", (shipments, goods, status) => {
    expect(deriveFulfillment({ items, shipments })).toBe(goods);
    expect(statusFromShipments("CONFIRMED", { items, shipments })).toBe(status);
    expect(statusFromShipments("CANCELLED", { items, shipments })).toBeNull();
  });

  it("the shopper reads what the three fields say together", () => {
    const say = (status: string, paymentStatus: string, fulfillmentStatus = "UNFULFILLED") => shopperStatus({ status, paymentStatus, fulfillmentStatus, paymentMethod: "COD" });
    expect([say("CONFIRMED", "COD_PENDING"), say("SHIPPED", "PAID", "PARTIALLY_FULFILLED"), say("SHIPPED", "PAID", "RTO"), say("CANCELLED", "REFUNDED")]).toEqual(["Order confirmed, pay on delivery", "Partly shipped", "Returning to the seller", "Cancelled, refunded"]);
  });
});

describe("What the merchant reads (MERCHANT_DASHBOARD 9.2)", () => {
  const order = { status: "CONFIRMED", paymentStatus: "PAID", fulfillmentStatus: "UNFULFILLED", paymentMethod: "RAZORPAY", fulfilmentType: "DELIVERY" };
  it("shows how far the order is", () => {
    const at = (status: string, more = {}) => orderPath({ ...order, status, ...more }).at;
    expect(["PENDING_PAYMENT", "PAID", "CONFIRMED", "READY_TO_SHIP", "SHIPPED", "DELIVERED", "RETURN_REQUESTED", "RETURNED"].map((s) => at(s))).toEqual([0, 0, 1, 3, 4, 5, 5, 5]);
    expect([at("CANCELLED"), at("FAILED")]).toEqual([null, null]);
    expect(orderPath({ ...order, status: "DELIVERED", fulfilmentType: "PICKUP" })).toMatchObject({ at: 4, steps: ["Received", "Confirmed", "Processing", "Ready to collect", "Collected"] });
    expect(at("CONFIRMED", { processingAt: new Date() })).toBe(2);
  });
  it("names one next step, and never asks to send what is not paid", () => {
    const next = (change: object, more = {}) => merchantNextStep({ ...order, ...change }, more).title;
    expect(next({ status: "PENDING_PAYMENT", paymentStatus: "UNPAID" })).toBe("Wait for the payment");
    expect(next({ status: "PENDING_PAYMENT", paymentMethod: "COD", paymentStatus: "COD_PENDING" })).toBe("Confirm the order");
    expect([next({}), next({ status: "READY_TO_SHIP" }), next({ status: "SHIPPED" }), next({ status: "SHIPPED" }, { courierReports: true }), next({ status: "SHIPPED", fulfillmentStatus: "PARTIALLY_FULFILLED" })]).toEqual(["Prepare and pack the order", "Hand over the parcel", "Mark as delivered", "On the way", "Pack the rest"]);
    expect(next({ status: "CANCELLED" }, { moneyToReturn: true })).toBe("Send the money back");
    expect([next({ status: "DELIVERED" }), next({ status: "FAILED" })]).toEqual(["Nothing to do", "Nothing to do"]);
    expect(merchantStatus({ ...order, status: "PENDING_PAYMENT" })).toBe("Waiting for payment");
  });
});

describe("The steps staff can choose", () => {
  const order = { status: "CONFIRMED", paymentStatus: "PAID", fulfillmentStatus: "UNFULFILLED", paymentMethod: "RAZORPAY", fulfilmentType: "DELIVERY", processingAt: null as Date | null };
  const own = (status: string) => [{ status, direction: "FORWARD", provider: "SELF_SHIP" }];
  const steps = (change: object, shipments: { status: string; direction: string; provider: string }[] = []) => possibleSteps({ ...order, ...change }, shipments, ["SHIPROCKET"]);
  it("offers only what is possible, and never confirms an unpaid online order", () => {
    expect(steps({ status: "PENDING_PAYMENT" })).toEqual(["CANCELLED"]);
    expect(steps({ status: "PENDING_PAYMENT", paymentMethod: "COD" })).toEqual(["CONFIRMED", "CANCELLED"]);
    expect(steps({})).toEqual(["PROCESSING", "PACKED", "SHIPPED", "CANCELLED"]);
    expect(steps({ processingAt: new Date() })).toEqual(["PACKED", "SHIPPED", "CANCELLED"]);
    expect(steps({ fulfilmentType: "PICKUP" })).toEqual(["PROCESSING", "PACKED", "CANCELLED"]);
    expect(steps({ status: "READY_TO_SHIP", fulfillmentStatus: "FULFILLED" }, own("BOOKED"))).toEqual(["SHIPPED", "DELIVERED", "CANCELLED"]);
    expect(steps({ status: "SHIPPED", fulfillmentStatus: "IN_TRANSIT" }, own("PICKED_UP"))).toEqual(["DELIVERED"]);
    for (const status of ["DELIVERED", "CANCELLED", "FAILED", "RETURNED", "RETURN_REQUESTED"]) expect(steps({ status }, own("DELIVERED"))).toEqual([]);
  });
  it("leaves parcels of a courier and orders in parts to the page of the order", () => {
    expect(steps({ status: "SHIPPED", fulfillmentStatus: "IN_TRANSIT" }, [{ status: "IN_TRANSIT", direction: "FORWARD", provider: "SHIPROCKET" }])).toEqual([]);
    expect(steps({ status: "SHIPPED", fulfillmentStatus: "PARTIALLY_FULFILLED" }, own("PICKED_UP"))).toEqual([]);
    expect(steps({ status: "SHIPPED", fulfillmentStatus: "RTO" }, own("RTO_DELIVERED"))).toEqual(["CANCELLED"]);
    expect(steps({}, own("PENDING"))).toEqual([]);
  });
});

describe("Terms of an order (ADR-047)", () => {
  it("keeps returns, exchanges and reports apart", () => {
    const rules = (r: object) => readReturnSettings({ returns: r });
    expect(termsFor(rules({}), true)).toEqual({ returnDays: 7, exchangeDays: null, problemDays: 7 });
    expect(termsFor(rules({ enabled: false, exchangeEnabled: true, exchangeWindowDays: 10 }), true)).toEqual({ returnDays: null, exchangeDays: 10, problemDays: 2 });
    expect(termsFor(rules({ exchangeEnabled: true, windowDays: 5 }), false)).toEqual({ returnDays: null, exchangeDays: 5, problemDays: 5 });
    expect(termsOf({ returnTerms: { returnDays: 3, exchangeDays: null, problemDays: 3 } }, rules({ windowDays: 30 })).returnDays).toBe(3);
    expect(termsOf({ returnTerms: null }, rules({ windowDays: 30 })).returnDays).toBe(30);
  });
  it("says on a product page only what the store does", () => {
    const text = (r: object, returnable = true) => { const rules = readReturnSettings({ returns: r }); return termsText(termsFor(rules, returnable), rules.enabled).join(" "); };
    expect(text({ enabled: false })).toMatch(/does not take returns.*damaged, faulty or wrong/);
    expect(text({ enabled: false })).not.toMatch(/exchange/);
    expect(text({}, false)).toMatch(/^This product cannot be returned/);
    expect(text({ exchangeEnabled: true })).toMatch(/return it within 7 days.*exchange within 7 days/);
  });
});

describe("Sharing a refund over the lines", () => {
  const line = (orderItemId: string | null, quantity: number, netInPaise: number, refundedInPaise = 0): RefundableLine => ({ orderItemId, quantity, netInPaise, refundedInPaise });
  it("three pieces for 1000 are 333, 333 and 334", () => {
    expect([piecesValue(line("a", 3, 1000), 1), piecesValue(line("a", 3, 1000, 333), 1), piecesValue(line("a", 3, 1000, 666), 1)]).toEqual([333, 333, 334]);
  });

  it("is always exact and never more than is left, for a thousand random orders", () => {
    let seed = 7;
    const random = (max: number) => (seed = (seed * 48271) % 2147483647) % (max + 1);
    for (let n = 0; n < 1000; n += 1) {
      const lines = Array.from({ length: 1 + random(4) }, (_, i) => line(`i${i}`, 1 + random(5), 1 + random(99999)));
      if (random(1)) lines.push(line(null, 1, 1 + random(9999)));
      const total = lines.reduce((s, l) => s + l.netInPaise, 0);
      for (let rest = total; rest > 0; ) {
        const chosen = random(1) ? lines.filter((l) => l.orderItemId && random(1)).map((l) => ({ orderItemId: l.orderItemId!, quantity: 1 + random(l.quantity - 1) })) : [];
        const amount = Math.min(rest, Math.max(1, random(2) ? itemsValue(lines, chosen) || rest : random(rest)));
        const parts = allocateRefund(lines, amount, chosen);
        expect(parts.reduce((a, b) => a + b, 0)).toBe(amount);
        parts.forEach((part, i) => {
          expect(part).toBeGreaterThanOrEqual(0);
          lines[i].refundedInPaise += part;
          expect(lines[i].refundedInPaise).toBeLessThanOrEqual(lines[i].netInPaise);
        });
        rest -= amount;
      }
    }
  });
});
