import type {
  CreateShipmentInput,
  CreateShipmentResult,
  ServiceabilityResult,
  ShippingProvider,
  TrackingResult,
} from "@/lib/shipping/types";

export class MockShippingProvider implements ShippingProvider {
  readonly providerKey = "MOCK" as const;

  async checkServiceability(pincode: string): Promise<ServiceabilityResult> {
    if (!/^\d{6}$/.test(pincode)) {
      return { serviceable: false, codAvailable: false, estimatedDays: "-", courierName: "Mock Express", message: "Invalid 6-digit pincode." };
    }
    if (pincode === "999999") {
      return { serviceable: false, codAvailable: false, estimatedDays: "-", courierName: "Mock Express", message: "Pincode 999999 is unserviceable." };
    }
    return {
      serviceable: true,
      codAvailable: true,
      estimatedDays: "2–4 days",
      courierName: "Mock Express",
      message: "Estimated delivery in 2–4 days (COD available).",
    };
  }

  async createShipment(input: CreateShipmentInput): Promise<CreateShipmentResult> {
    const awbNumber = `MOCKAWB-${input.orderNumber.replace(/[^A-Z0-9]/gi, "").slice(-8)}`;
    return {
      awbNumber,
      courierName: "Mock Express",
      labelUrl: `/api/stores/${input.storeId}/shipments/label?awb=${awbNumber}`,
      raw: { mock: true },
    };
  }

  async track(): Promise<TrackingResult> {
    return { status: "IN_TRANSIT", location: "Bengaluru Hub", message: "In transit (Mock)" };
  }

  async cancel(): Promise<{ ok: boolean; message: string }> {
    return { ok: true, message: "Mock shipment cancelled." };
  }

  async createReturn(input: { orderNumber: string }): Promise<{ reverseAwb: string }> {
    return { reverseAwb: `MOCKRET-${input.orderNumber}` };
  }

  async testConnection(): Promise<{ ok: boolean; message: string }> {
    return { ok: true, message: "Mock shipping provider ready." };
  }
}
