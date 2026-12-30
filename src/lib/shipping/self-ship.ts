import { randomBytes } from "node:crypto";
import { isValidIndianPincode } from "@/lib/shipping/guards";
import { BAD_PINCODE, type CreateShipmentInput, type CreateShipmentResult, type ServiceabilityResult, type ShippingProvider, type TrackingResult } from "@/lib/shipping/types";

/** The store brings or sends the parcel itself. Works also when every courier is down (SH-09). */
export class SelfShipProvider implements ShippingProvider {
  readonly providerKey = "SELF_SHIP" as const;

  async checkServiceability(pincode: string): Promise<ServiceabilityResult> {
    return isValidIndianPincode(pincode) ? { state: "YES", codAvailable: true, estimatedDays: null, message: "Delivery available." } : BAD_PINCODE;
  }

  async createShipment(input: CreateShipmentInput): Promise<CreateShipmentResult> {
    const awbNumber = `SELF-${randomBytes(4).toString("hex").toUpperCase()}`;
    return { awbNumber, courierName: "Self-ship", labelUrl: `/api/stores/${input.storeId}/shipments/label?awb=${awbNumber}` };
  }

  /** Nobody reports steps but the store. */
  async track(): Promise<TrackingResult> {
    return { status: null, events: [] };
  }

  async cancel(): Promise<{ ok: boolean; message: string }> {
    return { ok: true, message: "Parcel cancelled." };
  }

  async testConnection(): Promise<{ ok: boolean; message: string }> {
    return { ok: true, message: "Self-ship is always ready." };
  }
}
