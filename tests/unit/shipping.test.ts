import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_PARCEL, parcelSize, suggestParcel, volumeGrams } from "@/lib/shipping/parcel";
import { MockShippingProvider } from "@/lib/shipping/mock";
import { SelfShipProvider } from "@/lib/shipping/self-ship";
import { forgetShiprocketTokensForTests, ShiprocketShippingProvider, shiprocketStatus } from "@/lib/shipping/shiprocket";
import { CourierRefusedError, CourierUnknownError, type CreateShipmentInput } from "@/lib/shipping/types";
import { FakeShiprocket } from "../lib/fake-shiprocket";

const PARCEL: CreateShipmentInput = {
  storeId: "s1", orderId: "o1", orderNumber: "SC-10001", shipmentId: "shp_1", customerName: "Asha", customerPhone: "+919876543210", addressLine: "1 Hill Rd", city: "Pune", state: "Maharashtra", pincode: "411001",
  paymentMethod: "COD", totalInPaise: 50050, parcel: { weightGrams: 750, length: 30, breadth: 20, height: 4 }, items: [{ name: "Saree", sku: "S-1", quantity: 1, priceInPaise: 50050 }],
};

describe("Self-ship and the pretend courier", () => {
  it("check pincodes and make their own numbers", async () => {
    const [mock, own] = [new MockShippingProvider(), new SelfShipProvider()];
    expect([(await mock.checkServiceability("012345")).state, (await mock.checkServiceability("999999")).state, (await mock.checkServiceability("560001")).state, (await own.checkServiceability("56000")).state]).toEqual(["NO", "NO", "YES", "NO"]);
    expect((await mock.createShipment(PARCEL)).awbNumber).toMatch(/^MOCKAWB-/);
    expect((await own.createShipment(PARCEL)).awbNumber).toMatch(/^SELF-/);
  });
});

describe("Shiprocket (SHIPPING §6 to 9)", () => {
  let api: FakeShiprocket;
  const connect = (over = {}) => new ShiprocketShippingProvider({ email: "api@x.test", password: "right", ...over });
  beforeEach(() => {
    api = new FakeShiprocket();
    forgetShiprocketTokensForTests();
    vi.stubGlobal("fetch", vi.fn(api.fetch));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("books with the real state, our reference and the chosen pickup address", async () => {
    expect(await connect({ pickupLocation: "Godown" }).createShipment(PARCEL)).toMatchObject({ awbNumber: "AWB7000", courierName: "Fast", labelUrl: "https://labels.test/1.pdf" });
    expect(api.sent.find((s) => s.path === "/orders/create/adhoc")!.body).toMatchObject({ order_id: "shp_1", pickup_location: "Godown", billing_state: "Maharashtra", billing_phone: "9876543210", payment_method: "COD", sub_total: 500.5, weight: 0.75, length: 30, breadth: 20, height: 4 });
    expect([api.logins, api.charged]).toEqual([1, 1]);
  });

  it("booking again charges nothing and gives the same number", async () => {
    const first = await connect().createShipment(PARCEL);
    expect((await connect().createShipment(PARCEL)).awbNumber).toBe(first.awbNumber);
    expect([api.orders.size, api.charged]).toEqual([1, 1]);
  });

  it("a timeout after the charge finds the number; when nothing can be read the end stays open", async () => {
    api.assign = "timeout-after";
    expect((await connect().createShipment(PARCEL)).awbNumber).toBe("AWB7000");
    const other = { ...PARCEL, shipmentId: "shp_2" };
    api.assign = "timeout-before";
    await expect(connect().createShipment(other)).rejects.toBeInstanceOf(CourierUnknownError);
    api.assign = "ok";
    expect((await connect().createShipment(other)).awbNumber).toBe("AWB7001");
    expect(api.charged).toBe(2);
  });

  it("a refusal inside a normal answer is a refusal, never a made-up number", async () => {
    api.assign = "no-courier";
    await expect(connect().createShipment(PARCEL)).rejects.toThrow("Pincode not covered");
    api.assign = "wallet";
    await expect(connect().createShipment(PARCEL)).rejects.toThrow(/Add money to your Shiprocket wallet/);
    await expect(connect().createShipment(PARCEL)).rejects.toBeInstanceOf(CourierRefusedError);
    expect(api.charged).toBe(0);
  });

  it("logs in once more when the login has ended, and says plainly when the password is wrong", async () => {
    await connect().testConnection();
    api.tokenValid = false;
    expect(await connect().testConnection()).toMatchObject({ ok: true, message: expect.stringMatching(/"Home", pincode 560001.*only ₹42\.5/) });
    expect(api.logins).toBe(2);
    expect(await connect({ password: "wrong" }).testConnection()).toEqual({ ok: false, message: "Shiprocket refused the email or password of the API user." });
    api.down = true;
    expect((await connect().testConnection()).message).toMatch(/did not answer/);
  });

  it("pincodes: yes, no and unknown are three answers (AC-SHIP-06)", async () => {
    const ask = () => connect().checkServiceability("411001");
    expect(await ask()).toMatchObject({ state: "YES", codAvailable: true, estimatedDays: 3 });
    api.couriers = null;
    expect((await ask()).state).toBe("NO");
    api.couriers = [];
    expect((await ask()).state).toBe("UNKNOWN");
    api.down = true;
    expect(await ask()).toMatchObject({ state: "UNKNOWN", message: expect.stringContaining("still place your order") });
    expect(await connect({ password: "wrong" }).checkServiceability("411001")).toMatchObject({ state: "UNKNOWN" });
  });

  it("reads tracking by number, in order of time, and says nothing when there is no news", async () => {
    expect(await connect().track("AWB1")).toEqual({ status: null, events: [] });
    api.tracking = { track_status: 1, shipment_status: 7, shipment_track_activities: [{ date: "2026-12-29 11:37:00", activity: "Delivered", location: "PUNE", "sr-status": "7" }, { date: "2026-12-28 09:00:00", activity: "Left hub", location: "", "sr-status": "NA" }, { date: "nonsense", activity: "x" }] };
    const { status, events } = await connect().track("AWB1");
    expect(status).toBe("DELIVERED");
    expect(events.map((e) => [e.message, e.status, e.at.toISOString()])).toEqual([["Left hub", null, "2026-12-28T03:30:00.000Z"], ["Delivered", "DELIVERED", "2026-12-29T06:07:00.000Z"]]);
  });

  it.each([[[1, 2, 5], "BOOKED"], [[3, 4, 15, 19, 27, 52], "PICKUP_SCHEDULED"], [[6, 42], "PICKED_UP"], [[18, 22, 38, 39, 48], "IN_TRANSIT"], [[17], "OUT_FOR_DELIVERY"], [[21], "UNDELIVERED"], [[7, 26], "DELIVERED"], [[9, 40, 41, 46, 74], "RTO_INITIATED"], [[10, 14], "RTO_DELIVERED"], [[8, 45], "CANCELLED"], [[12, 24, 25, 44, 76], "LOST"], [[13, 20, 23, 16, 999, "", "NA", null, 0], null]] as const)("codes %j mean %s", (ids, status) => {
    for (const id of ids) expect(shiprocketStatus(id)).toBe(status);
    for (const id of ids) if (typeof id === "number") expect(shiprocketStatus(String(id))).toBe(status);
  });
});

describe("Size and weight of a parcel (SHIPPING §4)", () => {
  it("comes from the products, else a usual bag of clothes", () => {
    expect(suggestParcel([{ quantity: 2, weightGrams: null, dimensionsCm: null }])).toEqual(DEFAULT_PARCEL);
    expect(suggestParcel([{ quantity: 2, weightGrams: 400, dimensionsCm: { length: 30, width: 22, height: 3 } }, { quantity: 1, weightGrams: 150, dimensionsCm: { length: 20, breadth: 25, height: 2 } }])).toEqual({ weightGrams: 950, length: 30, breadth: 25, height: 8 });
    expect(volumeGrams({ weightGrams: 1, length: 40, breadth: 30, height: 20 })).toBe(4800);
    expect(parcelSize.safeParse({ ...DEFAULT_PARCEL, weightGrams: 0 }).success).toBe(false);
  });
});
