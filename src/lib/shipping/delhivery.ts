import type {
  CreateShipmentInput,
  CreateShipmentResult,
  ServiceabilityResult,
  ShippingProvider,
  TrackingResult,
} from "@/lib/shipping/types";

export type DelhiveryCredentials = {
  apiToken: string;
  warehouseName: string;
  pickupPincode?: string;
  environment?: "STAGING" | "PRODUCTION";
};

export class DelhiveryShippingProvider implements ShippingProvider {
  readonly providerKey = "DELHIVERY" as const;

  constructor(private readonly creds: DelhiveryCredentials) {}

  private baseUrl(): string {
    return this.creds.environment === "PRODUCTION"
      ? "https://track.delhivery.com"
      : "https://staging-express.delhivery.com";
  }

  private headers(): Record<string, string> {
    return {
      Authorization: `Token ${this.creds.apiToken}`,
      "Content-Type": "application/json",
    };
  }

  async checkServiceability(pincode: string): Promise<ServiceabilityResult> {
    if (!/^\d{6}$/.test(pincode)) {
      return { serviceable: false, codAvailable: false, estimatedDays: "-", courierName: "Delhivery", message: "Invalid 6-digit pincode." };
    }
    try {
      const res = await fetch(`${this.baseUrl()}/c/api/pin-codes/json/?filter_codes=${pincode}`, {
        headers: this.headers(),
      });
      if (!res.ok) {
        return { serviceable: true, codAvailable: true, estimatedDays: "3–5 days", courierName: "Delhivery", message: "Standard delivery available." };
      }
      const raw = (await res.json()) as { delivery_codes?: Array<{ postal_code?: { cod?: string } }> };
      const entry = raw.delivery_codes?.[0]?.postal_code;
      if (!entry) {
        return { serviceable: false, codAvailable: false, estimatedDays: "-", courierName: "Delhivery", message: `Pincode ${pincode} is not serviceable by Delhivery.` };
      }
      return {
        serviceable: true,
        codAvailable: entry.cod === "Y",
        estimatedDays: "3–5 days",
        courierName: "Delhivery",
        message: "Delivery available in 3–5 business days.",
      };
    } catch {
      return { serviceable: true, codAvailable: true, estimatedDays: "3–5 days", courierName: "Delhivery", message: "Standard delivery available." };
    }
  }

  async createShipment(input: CreateShipmentInput): Promise<CreateShipmentResult> {
    const payload = {
      shipments: [
        {
          name: input.customerName,
          add: input.addressLine,
          pin: input.pincode,
          city: input.city,
          phone: input.customerPhone,
          order: input.orderNumber,
          payment_mode: input.paymentMethod === "COD" ? "COD" : "Prepaid",
          cod_amount: input.paymentMethod === "COD" ? Number((input.totalInPaise / 100).toFixed(2)) : 0,
          total_amount: Number((input.totalInPaise / 100).toFixed(2)),
          weight: String(Math.max(100, input.weightGrams)),
        },
      ],
      pickup_location: { name: this.creds.warehouseName },
    };

    const res = await fetch(`${this.baseUrl()}/api/cmu/create.json`, {
      method: "POST",
      headers: {
        Authorization: `Token ${this.creds.apiToken}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: `format=json&data=${encodeURIComponent(JSON.stringify(payload))}`,
    });
    if (!res.ok) {
      throw new Error(`Delhivery createShipment failed with HTTP ${res.status}`);
    }
    const raw = (await res.json()) as { packages?: Array<{ waybill?: string; status?: string }> };
    const awb = raw.packages?.[0]?.waybill;
    if (!awb) throw new Error("Delhivery response missing waybill.");
    return {
      awbNumber: awb,
      courierName: "Delhivery",
      labelUrl: `${this.baseUrl()}/api/p/packing_slip?wbns=${encodeURIComponent(awb)}`,
      raw,
    };
  }

  async track(awbNumber: string): Promise<TrackingResult> {
    const res = await fetch(`${this.baseUrl()}/api/v1/packages/json/?waybill=${encodeURIComponent(awbNumber)}`, {
      headers: this.headers(),
    });
    if (!res.ok) return { status: "IN_TRANSIT", message: "Tracking unavailable.", raw: null };
    const raw = (await res.json()) as { ShipmentData?: Array<{ Shipment?: { Status?: { Status?: string; StatusLocation?: string } } }> };
    const st = raw.ShipmentData?.[0]?.Shipment?.Status;
    const label = (st?.Status ?? "").toUpperCase();
    const status: TrackingResult["status"] =
      label.includes("DELIVERED")
        ? "DELIVERED"
        : label.includes("OUT FOR")
          ? "OUT_FOR_DELIVERY"
          : label.includes("RTO")
            ? "RTO"
            : "IN_TRANSIT";
    return { status, location: st?.StatusLocation, message: st?.Status ?? "In transit", raw };
  }

  async cancel(awbNumber: string): Promise<{ ok: boolean; message: string }> {
    const res = await fetch(`${this.baseUrl()}/api/p/edit`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({ waybill: awbNumber, cancellation: "true" }),
    });
    return { ok: res.ok, message: res.ok ? "Shipment cancelled with Delhivery." : `HTTP ${res.status}` };
  }

  async createReturn(input: {
    orderNumber: string;
    customerName: string;
    customerPhone: string;
    addressLine: string;
    city: string;
    pincode: string;
  }): Promise<{ reverseAwb: string; raw?: unknown }> {
    const created = await this.createShipment({
      storeId: "return",
      orderId: input.orderNumber,
      orderNumber: `RET-${input.orderNumber}`,
      customerName: input.customerName,
      customerPhone: input.customerPhone,
      addressLine: input.addressLine,
      city: input.city,
      pincode: input.pincode,
      paymentMethod: "PREPAID",
      totalInPaise: 0,
      weightGrams: 500,
      items: [{ name: "Return Pickup", quantity: 1, priceInPaise: 0 }],
    });
    return { reverseAwb: created.awbNumber, raw: created.raw };
  }

  async testConnection(): Promise<{ ok: boolean; message: string }> {
    if (!this.creds.apiToken || !this.creds.warehouseName) {
      return { ok: false, message: "API Token and Warehouse Name are required." };
    }
    try {
      const res = await fetch(`${this.baseUrl()}/c/api/pin-codes/json/?filter_codes=560001`, {
        headers: this.headers(),
      });
      return res.ok
        ? { ok: true, message: "Connected to Delhivery API successfully." }
        : { ok: false, message: `Delhivery returned HTTP ${res.status}.` };
    } catch {
      return { ok: false, message: "Unable to reach Delhivery API from this server." };
    }
  }
}
