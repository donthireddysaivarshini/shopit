import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { createTwoStoreFixture, type TwoStoreFixture } from "../fixtures/two-stores";
import { FakeShiprocket } from "../lib/fake-shiprocket";
import { cancelOrder } from "@/lib/orders/cancel";
import { createShipment, finishWaitingShipments } from "@/lib/orders/shipments";
import { encryptShippingCredentials } from "@/lib/shipping/registry";
import { forgetShiprocketTokensForTests } from "@/lib/shipping/shiprocket";

/** AC-SHIP-02: clicking twice, or a timeout, never books or charges twice. */
describe("Booking a parcel with Shiprocket", () => {
  let fx: TwoStoreFixture;
  let storeId: string;
  let api: FakeShiprocket;
  let n = 0;
  const actor = { type: "STAFF" } as const;
  async function order() {
    const o = await prisma.order.create({
      data: {
        storeId, orderNumber: `CB-${Date.now()}-${(n += 1)}`, status: "CONFIRMED", paymentStatus: "PAID", paymentMethod: "RAZORPAY", customerName: "A", customerEmail: "a@cb.test", customerPhone: "+919800000001", subtotalInPaise: 100000, totalInPaise: 100000,
        shippingAddress: { addressLine: "1 Rd", city: "Pune", state: "Maharashtra", stateCode: "27", pincode: "411001" }, items: { create: { productNameSnapshot: "Saree", priceInPaiseSnapshot: 50000, quantity: 2 } },
      },
    });
    const row = () => prisma.order.findUniqueOrThrow({ where: { id: o.id }, include: { shipments: { orderBy: { createdAt: "asc" } } } });
    return { id: o.id, row, ship: () => createShipment({ storeId, orderId: o.id, actor, provider: "SHIPROCKET" }) };
  }
  const later = () => finishWaitingShipments(new Date(Date.now() + 10 * 60_000));

  beforeAll(async () => {
    fx = await createTwoStoreFixture("cour");
    storeId = fx.storeA.id;
    await prisma.merchantIntegration.create({ data: { storeId, provider: "SHIPROCKET", category: "SHIPPING", isEnabled: true, credentialMask: "", credentialsEnc: encryptShippingCredentials(storeId, "SHIPROCKET", { email: "api@x.test", password: "right" }) } });
  });
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    api = new FakeShiprocket();
    forgetShiprocketTokensForTests();
    vi.stubGlobal("fetch", vi.fn(api.fetch));
  });
  afterAll(async () => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    await prisma.order.deleteMany({ where: { storeId } });
    await fx.cleanup();
  });

  it("two clicks at the same moment book and charge once", async () => {
    const o = await order();
    const both = await Promise.allSettled([o.ship(), o.ship()]);
    expect(both.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(api.charged).toBe(1);
    expect(await o.row()).toMatchObject({ status: "READY_TO_SHIP", shipments: [{ status: "BOOKED", awbNumber: "AWB7000", courierName: "Fast" }] });
  });

  it("an unclear end stays open, blocks a second booking and cancelling, and is finished later without a second charge", async () => {
    const o = await order();
    api.assign = "timeout-after";
    api.readable = false;
    await expect(o.ship()).rejects.toThrow(/did not answer clearly/);
    expect(await o.row()).toMatchObject({ status: "CONFIRMED", shipments: [{ status: "PENDING" }] });
    await expect(o.ship()).rejects.toThrow(/being booked/);
    await expect(cancelOrder({ storeId, orderId: o.id, actor, reason: "Test", restock: true, refund: "NONE" })).rejects.toThrow(/being booked/);
    await later();
    expect((await o.row()).shipments[0].status).toBe("PENDING");
    Object.assign(api, { assign: "ok", readable: true });
    await Promise.all([later(), later()]);
    expect(api.charged).toBe(1);
    const row = await o.row();
    expect(row).toMatchObject({ status: "READY_TO_SHIP", shipments: [{ status: "BOOKED", awbNumber: "AWB7000" }] });
    expect(await prisma.orderEvent.count({ where: { orderId: o.id, type: "SHIPMENT_CREATED" } })).toBe(1);
  });

  it("a clear refusal books nothing, tells the reason and leaves the order ready for another try", async () => {
    const o = await order();
    api.assign = "wallet";
    await expect(o.ship()).rejects.toThrow("Nothing was booked. Add money to your Shiprocket wallet, then try again.");
    expect(await o.row()).toMatchObject({ status: "CONFIRMED", fulfillmentStatus: "UNFULFILLED", shipments: [{ status: "CANCELLED" }] });
    api.assign = "ok";
    await o.ship();
    expect((await o.row()).status).toBe("READY_TO_SHIP");
    expect(api.charged).toBe(1);
  });

  it("the courier is told first when a parcel is cancelled with its order", async () => {
    const o = await order();
    await o.ship();
    await cancelOrder({ storeId, orderId: o.id, actor, reason: "Test", restock: true, refund: "NONE" });
    expect(api.sent.at(-1)).toEqual({ path: "/orders/cancel/shipment/awbs", body: { awbs: ["AWB7000"] } });
    expect((await o.row()).status).toBe("CANCELLED");
  });
});
