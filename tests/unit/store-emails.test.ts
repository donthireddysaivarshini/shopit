import { describe, expect, it } from "vitest";
import { emailsOf, fillVariables, STORE_EMAILS, storeEmail, unknownVariables, type StoreEmailType, type Vars } from "@/lib/notifications/events";

const VARS: Vars = { customer_first_name: "Asha", store_name: "S", order_number: "SC-1", order_total: "₹1", courier: "", tracking_number: "", refund_amount: "", reason: "" };
const types = (event: Parameters<typeof emailsOf>[0]) => emailsOf(event).map((e) => e.type);

describe("Store emails (SHIPPING_AND_NOTIFICATION §11)", () => {
  it("every first text uses known placeholders only and leaves no hole when one is empty", () => {
    for (const type of Object.keys(STORE_EMAILS) as StoreEmailType[]) {
      const { subject, body } = storeEmail(type);
      expect(unknownVariables(subject + body), type).toEqual([]);
      expect(fillVariables(subject + body, VARS), type).not.toMatch(/\{\{| {2}| \./);
    }
    expect(unknownVariables("{{order_number}} {{password}} {{ x }}")).toEqual(["password", "x"]);
  });

  it("each step causes the right emails, and quiet steps cause none", () => {
    const track = (status: string, direction = "FORWARD") => types({ type: "TRACKING_UPDATED", metadata: { shipmentId: "s", status, direction } });
    expect(types({ type: "CREATED", toStatus: "CONFIRMED" })).toEqual(["ORDER_CONFIRMED", "MERCHANT_NEW_ORDER"]);
    expect(types({ type: "CREATED", toStatus: "PENDING_PAYMENT" })).toEqual([]);
    expect([track("PICKED_UP"), track("IN_TRANSIT"), track("DELIVERED"), track("UNDELIVERED"), track("RTO_INITIATED"), track("DELIVERED", "REVERSE"), track("LOST")]).toEqual([["ORDER_SHIPPED"], ["ORDER_SHIPPED"], ["ORDER_DELIVERED"], ["DELIVERY_FAILED", "MERCHANT_DELIVERY_FAILED"], ["MERCHANT_RTO"], [], []]);
    expect([types({ type: "CANCELLED", toStatus: "CANCELLED", actorType: "STAFF" }), types({ type: "CANCELLED", toStatus: "CANCELLED", actorType: "CUSTOMER" })]).toEqual([["ORDER_CANCELLED"], ["ORDER_CANCELLED", "MERCHANT_ORDER_CANCELLED"]]);
    expect([types({ type: "REFUND_INITIATED", metadata: { refundId: "r", method: "MANUAL" } }), types({ type: "NOTE_ADDED" }), types({ type: "INVOICE_ISSUED" }), types({ type: "RETURN_UPDATED", metadata: { status: "PICKUP_SCHEDULED" } })]).toEqual([[], [], [], []]);
  });
});
