import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { createTwoStoreFixture, type TwoStoreFixture } from "../fixtures/two-stores";
import { FakeShiprocket } from "../lib/fake-shiprocket";
import { cancelOrder } from "@/lib/orders/cancel";
import { moveReturn, requestReturn } from "@/lib/orders/returns";
import { createReturnPickup, createShipment, finishWaitingShipments, moveShipment } from "@/lib/orders/shipments";
import { POST as courierWebhook } from "@/app/api/webhooks/courier/[webhookToken]/route";
import { refreshShipmentTrackingAction, saveShippingIntegrationAction, updateShipmentStatusAction } from "@/lib/actions/shipping-actions";
import { syncDueShipments, syncShipment } from "@/lib/shipping/tracking";
import { encryptShippingCredentials } from "@/lib/shipping/registry";
import { forgetShiprocketTokensForTests } from "@/lib/shipping/shiprocket";

/** AC-SHIP-02: clicking twice, or a timeout, never books or charges twice. */
const session = vi.hoisted(() => ({ id: "" }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), unstable_cache: (load: unknown) => load }));
vi.mock("next/navigation", () => ({
  redirect: () => {
    throw new Error("NEXT_REDIRECT");
  },
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("@/lib/auth", () => ({ auth: async () => (session.id ? { user: session } : null) }));
// CI has a Redis but no worker inside the tests.
vi.mock("@/lib/queues", async (original) => ({ ...(await original<object>()), isWorkerAlive: async () => false }));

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

  describe("collecting a return", () => {
    async function approved() {
      const o = await order();
      const { shipmentId } = await o.ship();
      for (const id of [42, 7]) {
        api.tracking = { track_status: 1, shipment_status: id, shipment_track_activities: [] };
        await syncShipment(shipmentId);
      }
      const items = await prisma.orderItem.findMany({ where: { orderId: o.id } });
      const returnId = await requestReturn({ storeId, storeSettings: {}, orderId: o.id, items: [{ orderItemId: items[0].id, quantity: 1 }], type: "RETURN", reason: "Size or fit", note: null, photoIds: [], actor: { type: "CUSTOMER" } });
      await moveReturn({ storeId, returnId, to: "APPROVED", actor });
      api.charged = 0;
      api.sent = [];
      const back = () => prisma.shipment.findMany({ where: { orderId: o.id, direction: "REVERSE" }, orderBy: { createdAt: "asc" } });
      return { ...o, returnId, back, request: () => prisma.returnRequest.findUniqueOrThrow({ where: { id: returnId } }) };
    }

    it("goes from the customer to the shop, is charged once, and never changes where the order is", async () => {
      const r = await approved();
      const both = await Promise.allSettled([createReturnPickup(storeId, r.returnId, actor), createReturnPickup(storeId, r.returnId, actor)]);
      expect(both.filter((x) => x.status === "fulfilled")).toHaveLength(1);
      expect(api.charged).toBe(1);
      expect(api.sent.find((s) => s.path === "/orders/create/return")!.body).toMatchObject({ pickup_city: "Pune", pickup_state: "Maharashtra", pickup_phone: "9800000001", shipping_city: "Bengaluru", shipping_pincode: "560001", payment_method: "PREPAID", sub_total: 500 });
      expect(api.sent.find((s) => s.path === "/courier/assign/awb")!.body).toMatchObject({ is_return: 1 });
      const [parcel] = await r.back();
      expect(await r.request()).toMatchObject({ status: "PICKUP_SCHEDULED", reverseAwb: parcel.awbNumber });
      for (const id of [42, 7]) {
        api.tracking = { track_status: 1, shipment_status: id, shipment_track_activities: [] };
        await syncShipment(parcel.id);
      }
      expect((await r.back())[0].status).toBe("DELIVERED");
      // Only the merchant says that the goods are back (§8.4).
      expect(await r.request()).toMatchObject({ status: "PICKUP_SCHEDULED" });
      expect(await r.row()).toMatchObject({ status: "RETURN_REQUESTED", fulfillmentStatus: "DELIVERED" });
    });

    it("an unclear end is finished later with the saved number; a cancelled pickup can be arranged again", async () => {
      const r = await approved();
      Object.assign(api, { assign: "timeout-after", readable: false });
      await expect(createReturnPickup(storeId, r.returnId, actor)).rejects.toThrow(/did not answer clearly/);
      Object.assign(api, { assign: "ok", readable: true });
      await later();
      expect([api.charged, api.sent.filter((s) => s.path === "/orders/create/return").length]).toEqual([1, 1]);
      expect((await r.request()).status).toBe("PICKUP_SCHEDULED");
      await moveShipment({ storeId, shipmentId: (await r.back())[0].id, to: "CANCELLED", actor });
      expect((await r.request()).status).toBe("APPROVED");
      await createReturnPickup(storeId, r.returnId, actor);
      expect((await r.back()).map((s) => s.status)).toEqual(["CANCELLED", "BOOKED"]);
    });
  });

  describe("tracking (AC-SHIP-03, 04, 07)", () => {
    const news = (id: number, ...scans: [string, string, string][]) => ({ track_status: 1, shipment_status: id, shipment_track_activities: scans.map(([date, activity, code]) => ({ date, activity, location: "PUNE", "sr-status": code })) });
    const booked = async () => {
      const o = await order();
      const { shipmentId } = await o.ship();
      return { ...o, shipmentId, events: () => prisma.shipmentEvent.findMany({ where: { shipmentId }, orderBy: { occurredAt: "asc" } }) };
    };

    it("polling alone brings a parcel to delivered, with the courier's times, and old or repeated news changes nothing", async () => {
      const o = await booked();
      api.tracking = news(18, ["2099-01-01 10:00:00", "Picked up", "42"], ["2099-01-01 18:00:00", "Left hub", "NA"]);
      const midnight = new Date(Date.UTC(2027, 0, 1));
      expect(await syncDueShipments(midnight)).toMatchObject({ silent: 0 });
      expect(await o.row()).toMatchObject({ status: "SHIPPED", fulfillmentStatus: "IN_TRANSIT" });
      const count = (await o.events()).length;
      await syncShipment(o.shipmentId);
      expect((await o.events()).length).toBe(count);
      api.tracking = news(7, ["2099-01-01 10:00:00", "Picked up", "42"], ["2099-01-03 11:37:00", "Delivered", "7"]);
      await Promise.all([syncShipment(o.shipmentId), syncShipment(o.shipmentId)]);
      const row = await o.row();
      expect(row).toMatchObject({ status: "DELIVERED", shipments: [{ status: "DELIVERED", deliveredAt: new Date("2099-01-03T06:07:00Z") }] });
      expect(await prisma.orderEvent.count({ where: { orderId: o.id, toStatus: "DELIVERED" } })).toBe(1);
      api.tracking = news(18);
      await syncShipment(o.shipmentId);
      expect((await o.row()).status).toBe("DELIVERED");
    });

    it("asks each state at its own rhythm, and stops after some silent answers", async () => {
      await prisma.shipment.updateMany({ where: { storeId }, data: { status: "CANCELLED" } });
      const o = await booked();
      const at = (hour: number) => syncDueShipments(new Date(Date.UTC(2027, 0, 1, hour)));
      const before = Math.floor(Date.UTC(2027, 0, 1) / 3_600_000) % 12;
      expect(before).toBe(0);
      expect([(await at(1)).asked, (await at(5)).asked, (await at(6)).asked]).toEqual([0, 0, 1]);
      await prisma.shipment.update({ where: { id: o.shipmentId }, data: { status: "OUT_FOR_DELIVERY" } });
      expect((await at(1)).asked).toBe(1);
      await prisma.shipment.update({ where: { id: o.shipmentId }, data: { createdAt: new Date(Date.UTC(2026, 9, 1)) } });
      expect((await at(1)).asked).toBe(0);
      for (let i = 0; i < 7; i += 1) await booked();
      api.down = true;
      expect(await at(6)).toEqual({ asked: 5, silent: 5 });
    });

    it("a parcel that comes back: the merchant can close the order, or send it again", async () => {
      const o = await booked();
      api.tracking = news(9);
      await syncShipment(o.shipmentId); // from "booked" straight to "coming back" is not believed
      expect((await o.row()).shipments[0].status).toBe("BOOKED");
      for (const id of [42, 21, 9, 10]) {
        api.tracking = news(id);
        await syncShipment(o.shipmentId);
      }
      expect(await o.row()).toMatchObject({ status: "SHIPPED", fulfillmentStatus: "RTO", shipments: [{ status: "RTO_DELIVERED" }] });
      await o.ship();
      expect(await o.row()).toMatchObject({ status: "SHIPPED", fulfillmentStatus: "FULFILLED" });
    });

    it("connects only with working keys, shows the message key once, and a message is only a hint", async () => {
      await prisma.shipment.deleteMany({ where: { storeId } }); // the pretend courier counts from the start in each test
      session.id = fx.storeA.ownerId;
      const save = (values: Record<string, string>) => {
        const fd = new FormData();
        for (const [k, v] of Object.entries({ isEnabled: "on", ...values })) fd.set(k, v);
        return saveShippingIntegrationAction(storeId, "SHIPROCKET", { error: null, success: null }, fd);
      };
      expect((await save({ password: "wrong" })).error).toMatch(/refused the email or password/);
      expect((await save({ pickupLocation: "Nowhere" })).error).toMatch(/does not know this pickup/);
      const first = await save({ pickupLocation: "Godown" });
      expect(first).toMatchObject({ error: null, success: expect.stringContaining('"Godown", pincode 400001') });
      expect((await save({})).webhook).toBeUndefined();
      const row = await prisma.merchantIntegration.findUniqueOrThrow({ where: { storeId_provider: { storeId, provider: "SHIPROCKET" } } });
      expect(row).toMatchObject({ credentialMask: "a***@x.test", publicConfig: { pickups: ["Home", "Godown"], pickupLocation: "Godown" } });
      expect(JSON.stringify(row)).not.toContain(first.webhook!.key);
      expect((await saveShippingIntegrationAction(storeId, "DELHIVERY", { error: null, success: null }, new FormData())).error).toMatch(/Unsupported/);

      const o = await booked();
      const awb = (await o.row()).shipments[0].awbNumber;
      const send = (key: string, body: object, token = first.webhook!.url.split("/").pop()!) => courierWebhook(new Request("http://x.test", { method: "POST", headers: { "x-api-key": key }, body: JSON.stringify(body) }), { params: Promise.resolve({ webhookToken: token }) }).then((r) => r.status);
      const lie = { awb, current_status: "Delivered", shipment_status_id: 7, customer: "Asha, 12 Hill Road" };
      expect([await send("false", lie), await send("", lie), await send(first.webhook!.key, lie, "nobody")]).toEqual([401, 401, 404]);
      expect(await send(first.webhook!.key, lie)).toBe(200); // the courier itself says nothing of the kind
      expect((await o.row()).status).toBe("READY_TO_SHIP");
      api.tracking = news(17, ["2099-01-01 10:00:00", "Out for delivery", "17"]);
      expect([await send(first.webhook!.key, { ...lie, n: 2 }), await send(first.webhook!.key, {}), await send(first.webhook!.key, { awb: "OTHER" })]).toEqual([200, 200, 200]);
      expect((await o.row()).shipments[0].status).toBe("OUT_FOR_DELIVERY");
      expect(JSON.stringify(await prisma.webhookEventLog.findMany({ where: { storeId } }))).not.toContain("Hill Road");
      expect((await updateShipmentStatusAction(storeId, o.shipmentId, "DELIVERED")).error).toMatch(/reports the steps itself/);
      expect((await refreshShipmentTrackingAction(storeId, o.shipmentId)).ok).toBe(true);
      session.id = fx.storeB.ownerId;
      expect((await refreshShipmentTrackingAction(fx.storeB.id, o.shipmentId)).error).toMatch(/not found/);
    });
  });
});
