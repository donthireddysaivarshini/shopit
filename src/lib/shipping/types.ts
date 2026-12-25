export type ShippingProviderKey = "DELHIVERY" | "SHIPROCKET" | "SELF_SHIP" | "MOCK";

export type ServiceabilityResult = {
  serviceable: boolean;
  codAvailable: boolean;
  estimatedDays: string;
  courierName: string;
  message: string;
};

export type CreateShipmentInput = {
  storeId: string;
  orderId: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  addressLine: string;
  city: string;
  pincode: string;
  paymentMethod: string;
  totalInPaise: number;
  weightGrams: number;
  items: Array<{ name: string; quantity: number; priceInPaise: number }>;
};

export type CreateShipmentResult = {
  awbNumber: string;
  courierName: string;
  labelUrl: string | null;
  raw?: unknown;
};

export type TrackingResult = {
  status: "MANIFESTED" | "IN_TRANSIT" | "OUT_FOR_DELIVERY" | "DELIVERED" | "RTO" | "CANCELLED";
  location?: string;
  message: string;
  raw?: unknown;
};

export interface ShippingProvider {
  readonly providerKey: ShippingProviderKey;
  checkServiceability(pincode: string): Promise<ServiceabilityResult>;
  createShipment(input: CreateShipmentInput): Promise<CreateShipmentResult>;
  track(awbNumber: string): Promise<TrackingResult>;
  cancel(awbNumber: string): Promise<{ ok: boolean; message: string }>;
  createReturn(input: {
    orderNumber: string;
    customerName: string;
    customerPhone: string;
    addressLine: string;
    city: string;
    pincode: string;
  }): Promise<{ reverseAwb: string; raw?: unknown }>;
  testConnection(): Promise<{ ok: boolean; message: string }>;
}
