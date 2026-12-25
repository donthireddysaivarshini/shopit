import { randomBytes } from "node:crypto";
import type {
  CreateShipmentInput,
  CreateShipmentResult,
  ServiceabilityResult,
  ShippingProvider,
  TrackingResult,
} from "@/lib/shipping/types";

export class SelfShipProvider implements ShippingProvider {
  readonly providerKey = "SELF_SHIP" as const;

  async checkServiceability(pincode: string): Promise<ServiceabilityResult> {
    if (!/^\d{6}$/.test(pincode)) {
      return { serviceable: false, codAvailable: false, estimatedDays: "-", courierName: "Self-ship", message: "Enter a valid 6-digit pincode." };
    }
    return {
      serviceable: true,
      codAvailable: true,
      estimatedDays: "3–6 days",
      courierName: "Self-ship",
      message: "Delivery available in 3–6 days.",
    };
  }

  async createShipment(input: CreateShipmentInput): Promise<CreateShipmentResult> {
    const awbNumber = `SELF-${randomBytes(4).toString("hex").toUpperCase()}`;
    return {
      awbNumber,
      courierName: "Self-ship",
      labelUrl: `/api/stores/${input.storeId}/shipments/label?awb=${awbNumber}`,
      raw: { selfShip: true },
    };
  }

  async track(): Promise<TrackingResult> {
    return { status: "IN_TRANSIT", message: "Dispatched via merchant self-shipping." };
  }

  async cancel(): Promise<{ ok: boolean; message: string }> {
    return { ok: true, message: "Self-ship consignment cancelled." };
  }

  async createReturn(input: { orderNumber: string }): Promise<{ reverseAwb: string }> {
    return { reverseAwb: `SELF-RET-${input.orderNumber}` };
  }

  async testConnection(): Promise<{ ok: boolean; message: string }> {
    return { ok: true, message: "Self-ship is always ready." };
  }
}
