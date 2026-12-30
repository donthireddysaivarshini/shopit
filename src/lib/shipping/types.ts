import type { ShipmentStatus } from "@/lib/orders/states";
import type { ParcelSize } from "@/lib/shipping/parcel";

export type ShippingProviderKey = "DELHIVERY" | "SHIPROCKET" | "SELF_SHIP" | "MOCK";

/** The courier said no. The message is for the merchant. Nothing was booked. */
export class CourierRefusedError extends Error {}
/** No clear answer: it may have been booked. Ask again later, never book anew. */
export class CourierUnknownError extends Error {}

export type ServiceabilityResult = {
  /** UNKNOWN is never shown as "available" and never blocks an order (SHIPPING §3, AC-SHIP-06). */
  state: "YES" | "NO" | "UNKNOWN";
  codAvailable: boolean;
  estimatedDays: number | null;
  message: string;
};

export type CreateShipmentInput = {
  storeId: string;
  orderId: string;
  orderNumber: string;
  /** Our own id of the parcel. The courier gets it as reference, so a repeated call books nothing new. */
  shipmentId: string;
  customerName: string;
  customerPhone: string;
  addressLine: string;
  city: string;
  state: string;
  pincode: string;
  paymentMethod: string;
  /** Value of the parcel; for cash orders the amount to collect. */
  totalInPaise: number;
  parcel: ParcelSize;
  items: Array<{ name: string; sku: string | null; quantity: number; priceInPaise: number }>;
};

export type CreateShipmentResult = {
  awbNumber: string;
  courierName: string;
  labelUrl: string | null;
  raw?: unknown;
};

export type TrackingEvent = { status: ShipmentStatus | null; message: string; location: string | null; at: Date; code: string | null };
export type TrackingResult = {
  /** Null: the courier has no news or an unknown code. The parcel keeps its status. */
  status: ShipmentStatus | null;
  events: TrackingEvent[];
};

export interface ShippingProvider {
  readonly providerKey: ShippingProviderKey;
  checkServiceability(pincode: string, options?: { cod?: boolean; weightGrams?: number }): Promise<ServiceabilityResult>;
  /** Throws CourierRefusedError or CourierUnknownError. Safe to repeat with the same shipmentId. */
  createShipment(input: CreateShipmentInput): Promise<CreateShipmentResult>;
  /**
   * Collects a return at the customer. `known` is the courier's own id from an earlier try; `save` keeps
   * it before anything is charged. Missing: this courier does not collect returns for us.
   */
  createReturn?(input: CreateShipmentInput, known: string | null, save: (id: string) => Promise<void>): Promise<CreateShipmentResult>;
  track(awbNumber: string): Promise<TrackingResult>;
  cancel(awbNumber: string): Promise<{ ok: boolean; message: string }>;
  testConnection(): Promise<{ ok: boolean; message: string }>;
}

export const BAD_PINCODE: ServiceabilityResult = { state: "NO", codAvailable: false, estimatedDays: null, message: "Enter a valid 6-digit pincode." };
export const PINCODE_UNKNOWN: ServiceabilityResult = { state: "UNKNOWN", codAvailable: true, estimatedDays: null, message: "We couldn't check right now. You can still place your order." };
