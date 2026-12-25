import { describe, expect, it } from "vitest";
import { SelfShipProvider } from "@/lib/shipping/self-ship";
import { MockShippingProvider } from "@/lib/shipping/mock";

describe("Phase 13 Shipping Provider Adapters (Unit)", () => {
  it("validates pincode serviceability and generates AWB for Self-ship and Mock adapters", async () => {
    const mock = new MockShippingProvider();
    expect((await mock.checkServiceability("123")).serviceable).toBe(false);
    expect((await mock.checkServiceability("999999")).serviceable).toBe(false);
    const ok = await mock.checkServiceability("560001");
    expect(ok.serviceable).toBe(true);
    expect(ok.codAvailable).toBe(true);

    const ship = await mock.createShipment({
      storeId: "s1",
      orderId: "o1",
      orderNumber: "SO-TEST1234",
      customerName: "Asha",
      customerPhone: "9876543210",
      addressLine: "1 MG Rd",
      city: "Bengaluru",
      pincode: "560001",
      paymentMethod: "COD",
      totalInPaise: 50000,
      weightGrams: 500,
      items: [{ name: "Coffee", quantity: 1, priceInPaise: 50000 }],
    });
    expect(ship.awbNumber).toMatch(/^MOCKAWB-/);

    const selfShip = new SelfShipProvider();
    const selfCreated = await selfShip.createShipment({
      storeId: "s1",
      orderId: "o1",
      orderNumber: "SO-TEST1234",
      customerName: "Asha",
      customerPhone: "9876543210",
      addressLine: "1 MG Rd",
      city: "Bengaluru",
      pincode: "560001",
      paymentMethod: "PHONEPE",
      totalInPaise: 50000,
      weightGrams: 500,
      items: [{ name: "Coffee", quantity: 1, priceInPaise: 50000 }],
    });
    expect(selfCreated.awbNumber).toMatch(/^SELF-/);
  });
});
