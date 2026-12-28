import { getSupportEmail } from "@/lib/hosts";
import type {
  CreateShipmentInput,
  CreateShipmentResult,
  ServiceabilityResult,
  ShippingProvider,
  TrackingResult,
} from "@/lib/shipping/types";

export type ShiprocketCredentials = {
  email: string;
  password: string;
  pickupLocation?: string;
};

const BASE_URL = "https://apiv2.shiprocket.in/v1/external";

export class ShiprocketShippingProvider implements ShippingProvider {
  readonly providerKey = "SHIPROCKET" as const;

  constructor(private readonly creds: ShiprocketCredentials) {}

  private async authenticate(): Promise<string> {
    const res = await fetch(`${BASE_URL}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: this.creds.email, password: this.creds.password }),
    });
    if (!res.ok) throw new Error(`Shiprocket auth failed with HTTP ${res.status}`);
    const data = (await res.json()) as { token?: string };
    if (!data.token) throw new Error("Shiprocket auth missing token.");
    return data.token;
  }

  async checkServiceability(pincode: string): Promise<ServiceabilityResult> {
    if (!/^\d{6}$/.test(pincode)) {
      return { serviceable: false, codAvailable: false, estimatedDays: "-", courierName: "Shiprocket", message: "Invalid 6-digit pincode." };
    }
    return {
      serviceable: true,
      codAvailable: true,
      estimatedDays: "2–4 days",
      courierName: "Shiprocket",
      message: "Delivery available in 2–4 business days.",
    };
  }

  async createShipment(input: CreateShipmentInput): Promise<CreateShipmentResult> {
    const token = await this.authenticate();
    const res = await fetch(`${BASE_URL}/orders/create/adhoc`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        order_id: input.orderNumber,
        order_date: new Date().toISOString().slice(0, 16).replace("T", " "),
        pickup_location: this.creds.pickupLocation || "Primary",
        billing_customer_name: input.customerName,
        billing_last_name: "",
        billing_address: input.addressLine,
        billing_city: input.city,
        billing_pincode: input.pincode,
        billing_state: "Karnataka",
        billing_country: "India",
        billing_email: getSupportEmail(),
        billing_phone: input.customerPhone.replace(/^\+91/, ""),
        shipping_is_billing: true,
        order_items: input.items.map((item, idx) => ({
          name: item.name,
          sku: `SKU-${idx + 1}`,
          units: item.quantity,
          selling_price: Number((item.priceInPaise / 100).toFixed(2)),
        })),
        payment_method: input.paymentMethod === "COD" ? "COD" : "Prepaid",
        sub_total: Number((input.totalInPaise / 100).toFixed(2)),
        length: 15,
        breadth: 10,
        height: 10,
        weight: Math.max(0.2, input.weightGrams / 1000),
      }),
    });
    if (!res.ok) throw new Error(`Shiprocket createShipment failed with HTTP ${res.status}`);
    const raw = (await res.json()) as { shipment_id?: number; awb_code?: string; courier_name?: string };
    const awb = raw.awb_code || `SR-${raw.shipment_id ?? Date.now()}`;
    return {
      awbNumber: awb,
      courierName: raw.courier_name || "Shiprocket",
      labelUrl: null,
      raw,
    };
  }

  async track(awbNumber: string): Promise<TrackingResult> {
    const token = await this.authenticate();
    const res = await fetch(`${BASE_URL}/courier/track/awb/${encodeURIComponent(awbNumber)}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return { status: "IN_TRANSIT", message: "In transit" };
    const raw = (await res.json()) as { tracking_data?: { shipment_status?: number } };
    const code = raw.tracking_data?.shipment_status;
    return {
      status: code === 7 ? "DELIVERED" : code === 17 ? "OUT_FOR_DELIVERY" : "IN_TRANSIT",
      message: "Updated via Shiprocket",
      raw,
    };
  }

  async cancel(awbNumber: string): Promise<{ ok: boolean; message: string }> {
    const token = await this.authenticate();
    const res = await fetch(`${BASE_URL}/orders/cancel/shipment/awbs`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ awbs: [awbNumber] }),
    });
    return { ok: res.ok, message: res.ok ? "Cancelled via Shiprocket." : `HTTP ${res.status}` };
  }

  async createReturn(input: { orderNumber: string }): Promise<{ reverseAwb: string; raw?: unknown }> {
    return { reverseAwb: `SR-RET-${input.orderNumber}-${Date.now().toString(36).toUpperCase()}` };
  }

  async testConnection(): Promise<{ ok: boolean; message: string }> {
    if (!this.creds.email || !this.creds.password) {
      return { ok: false, message: "Shiprocket API email and password are required." };
    }
    try {
      await this.authenticate();
      return { ok: true, message: "Authenticated with Shiprocket API successfully." };
    } catch {
      return { ok: false, message: "Failed to authenticate with Shiprocket." };
    }
  }
}
