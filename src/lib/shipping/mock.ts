import { isValidIndianPincode } from "@/lib/shipping/guards";
import { BAD_PINCODE, type CreateShipmentInput, type CreateShipmentResult, type ServiceabilityResult, type ShippingProvider, type TrackingResult } from "@/lib/shipping/types";

/** Pretend courier for development; never built in production (registry). It does not serve 999999. */
export class MockShippingProvider implements ShippingProvider {
  readonly providerKey = "MOCK" as const;

  async checkServiceability(pincode: string): Promise<ServiceabilityResult> {
    if (!isValidIndianPincode(pincode)) return BAD_PINCODE;
    if (pincode === "999999") return { state: "NO", codAvailable: false, estimatedDays: null, message: "We don't deliver to this pincode yet." };
    return { state: "YES", codAvailable: true, estimatedDays: 3, message: "Delivery available, usually in 3 days." };
  }

  async createShipment(input: CreateShipmentInput): Promise<CreateShipmentResult> {
    const awbNumber = `MOCKAWB-${input.shipmentId.slice(-10).toUpperCase()}`;
    return { awbNumber, courierName: "Mock Express", labelUrl: `/api/stores/${input.storeId}/shipments/label?awb=${awbNumber}` };
  }

  async track(): Promise<TrackingResult> {
    return { status: null, events: [] };
  }

  async cancel(): Promise<{ ok: boolean; message: string }> {
    return { ok: true, message: "Mock shipment cancelled." };
  }

  async testConnection(): Promise<{ ok: boolean; message: string }> {
    return { ok: true, message: "Mock shipping provider ready." };
  }
}
