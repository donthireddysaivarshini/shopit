import type {
  CreateShipmentInput,
  CreateShipmentResult,
  ServiceabilityResult,
  ShippingProvider,
  TrackingResult,
} from "@/lib/shipping/types";
import { isValidIndianPincode } from "@/lib/shipping/guards";
import { BAD_PINCODE, PINCODE_UNKNOWN } from "@/lib/shipping/types";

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
    if (!isValidIndianPincode(pincode)) return BAD_PINCODE;
    try {
      const res = await fetch(`${this.baseUrl()}/c/api/pin-codes/json/?filter_codes=${pincode}`, { headers: this.headers(), signal: AbortSignal.timeout(4000) });
      if (!res.ok) return PINCODE_UNKNOWN;
      const entry = ((await res.json()) as { delivery_codes?: Array<{ postal_code?: { cod?: string } }> }).delivery_codes?.[0]?.postal_code;
      return entry ? { state: "YES", codAvailable: entry.cod === "Y", estimatedDays: null, message: "Delivery available." } : { state: "NO", codAvailable: false, estimatedDays: null, message: "We don't deliver to this pincode yet." };
    } catch {
      return PINCODE_UNKNOWN;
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
          weight: String(Math.max(100, input.parcel.weightGrams)),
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

  /** Not read yet: the store reports the steps itself. */
  async track(): Promise<TrackingResult> {
    return { status: null, events: [] };
  }

  async cancel(awbNumber: string): Promise<{ ok: boolean; message: string }> {
    const res = await fetch(`${this.baseUrl()}/api/p/edit`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({ waybill: awbNumber, cancellation: "true" }),
    });
    return { ok: res.ok, message: res.ok ? "Shipment cancelled with Delhivery." : `HTTP ${res.status}` };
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
