import { createHash } from "node:crypto";
import { getSupportEmail } from "@/lib/hosts";
import type { ShipmentStatus } from "@/lib/orders/states";
import { isValidIndianPincode } from "@/lib/shipping/guards";
import { BAD_PINCODE, CourierRefusedError, CourierUnknownError, PINCODE_UNKNOWN, type CreateShipmentInput, type CreateShipmentResult, type ServiceabilityResult, type ShippingProvider, type TrackingResult } from "@/lib/shipping/types";

/**
 * Shiprocket (SHIPPING §6 to 9). Formats from apidocs.shiprocket.in, read on 30 Dec 2026. A refusal
 * can arrive with HTTP 200, and each new tracking number costs the merchant money.
 */
export type ShiprocketCredentials = { email: string; password: string; pickupLocation?: string };

const BASE_URL = "https://apiv2.shiprocket.in/v1/external";
const TOKEN_MS = 9 * 24 * 3_600_000; // they last 10 days
const tokens = new Map<string, { token: string; until: number }>();

const STATUS_BY_ID = new Map<number, ShipmentStatus>(
  (
    [
      ["BOOKED", [1, 2, 5]], ["PICKUP_SCHEDULED", [3, 4, 15, 19, 27, 52]], ["PICKED_UP", [6, 42]], ["IN_TRANSIT", [18, 22, 38, 39, 48]], ["OUT_FOR_DELIVERY", [17]], ["UNDELIVERED", [21]],
      ["DELIVERED", [7, 26]], ["RTO_INITIATED", [9, 40, 41, 46, 74]], ["RTO_DELIVERED", [10, 14]], ["CANCELLED", [8, 45]], ["LOST", [12, 24, 25, 44, 76]],
    ] as [ShipmentStatus, number[]][]
  ).flatMap(([status, ids]) => ids.map((id) => [id, status] as const))
);
/** By number, never by label (§9). Unknown numbers change nothing. */
export const shiprocketStatus = (id: unknown): ShipmentStatus | null => STATUS_BY_ID.get(typeof id === "number" ? id : Number(id || Number.NaN)) ?? null;

type Json = Record<string, unknown>;
const obj = (value: unknown): Json => (value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : {});
const list = (value: unknown): Json[] => (Array.isArray(value) ? value.map(obj) : []);
const text = (value: unknown): string => (typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "");
const sizeOf = ({ parcel }: CreateShipmentInput) => ({ length: parcel.length, breadth: parcel.breadth, height: parcel.height, weight: Math.max(0.01, parcel.weightGrams / 1000) });
const phoneOf = (raw: string) => raw.replace(/\D/g, "").slice(-10);
const itemsOf = (input: CreateShipmentInput) => input.items.map((item, i) => ({ name: item.name.slice(0, 255), sku: (item.sku || `ITEM-${i + 1}`).slice(0, 70), units: item.quantity, selling_price: rupees(item.priceInPaise) }));
const rupees = (paise: number) => Number((paise / 100).toFixed(2));

export class ShiprocketShippingProvider implements ShippingProvider {
  readonly providerKey = "SHIPROCKET" as const;

  constructor(private readonly creds: ShiprocketCredentials) {}

  private get tokenKey() {
    return createHash("sha256").update(`${this.creds.email}\n${this.creds.password}`).digest("hex");
  }

  private async send(path: string, init: RequestInit, timeoutMs: number): Promise<{ status: number; body: Json }> {
    try {
      const res = await fetch(`${BASE_URL}${path}`, { ...init, signal: AbortSignal.timeout(timeoutMs) });
      return { status: res.status, body: obj(await res.json().catch(() => null)) };
    } catch {
      throw new CourierUnknownError("Shiprocket did not answer.");
    }
  }

  private async login(timeoutMs: number): Promise<string> {
    const { status, body } = await this.send("/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: this.creds.email, password: this.creds.password }) }, timeoutMs);
    if (status === 429 || status >= 500) throw new CourierUnknownError("Shiprocket did not answer.");
    const token = text(body.token);
    if (!token) throw new CourierRefusedError("Shiprocket refused the email or password of the API user.");
    tokens.set(this.tokenKey, { token, until: Date.now() + TOKEN_MS });
    return token;
  }

  private async call(path: string, body?: unknown, timeoutMs = 15_000): Promise<Json> {
    for (let attempt = 0; ; attempt += 1) {
      const known = tokens.get(this.tokenKey);
      const token = known && known.until > Date.now() ? known.token : await this.login(timeoutMs);
      const res = await this.send(path, { method: body === undefined ? "GET" : "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, timeoutMs);
      if (res.status === 401 && attempt === 0) {
        tokens.delete(this.tokenKey); // one fresh login (§6)
        continue;
      }
      if (res.status === 401) throw new CourierRefusedError("Shiprocket refused the email or password of the API user.");
      if (res.status === 429 || res.status >= 500) throw new CourierUnknownError(`Shiprocket: HTTP ${res.status}.`);
      if (res.status >= 400) throw new CourierRefusedError(`Shiprocket: ${text(res.body.message).slice(0, 200) || "the request was refused."}`);
      return res.body;
    }
  }

  /** Names as Shiprocket knows them; one of them is chosen, never typed (§4). */
  async pickupNames(): Promise<string[]> {
    return list(obj((await this.call("/settings/company/pickup")).data).shipping_address).map((a) => text(a.pickup_location)).filter(Boolean);
  }

  private async pickup(timeoutMs?: number): Promise<{ name: string; pincode: string; address: Json }> {
    const all = list(obj((await this.call("/settings/company/pickup", undefined, timeoutMs)).data).shipping_address);
    const wanted = this.creds.pickupLocation;
    const found = all.find((a) => text(a.pickup_location) === wanted) ?? all.find((a) => Number(a.is_primary_location) === 1) ?? all[0];
    if (!found) throw new CourierRefusedError("Shiprocket has no pickup address yet. Add one in Shiprocket first.");
    return { name: text(found.pickup_location), pincode: text(found.pin_code), address: found };
  }

  async checkServiceability(pincode: string, { cod = false, weightGrams = 500 } = {}): Promise<ServiceabilityResult> {
    if (!isValidIndianPincode(pincode)) return BAD_PINCODE;
    try {
      const from = await this.pickup(4000);
      const query = new URLSearchParams({ pickup_postcode: from.pincode, delivery_postcode: pincode, weight: String(Math.max(0.1, weightGrams / 1000)), cod: cod ? "1" : "0" });
      const body = await this.call(`/courier/serviceability/?${query}`, undefined, 4000).catch((err: unknown) => {
        // "No courier" can come as a refusal or inside a normal answer.
        if (err instanceof CourierRefusedError && /courier|delivery pincode/i.test(err.message)) return { status: 404 } as Json;
        throw err;
      });
      const couriers = list(obj(body.data).available_courier_companies).filter((c) => Number(c.blocked ?? 0) !== 1);
      if (couriers.length === 0) return Number(body.status) === 404 ? { state: "NO", codAvailable: false, estimatedDays: null, message: "We don't deliver to this pincode yet." } : PINCODE_UNKNOWN;
      const days = couriers.map((c) => Number(c.estimated_delivery_days)).filter((d) => Number.isFinite(d) && d > 0);
      const estimatedDays = days.length > 0 ? Math.min(...days) : null;
      return { state: "YES", codAvailable: couriers.some((c) => Number(c.cod) === 1), estimatedDays, message: estimatedDays ? `Delivery available, usually in ${estimatedDays} days.` : "Delivery available." };
    } catch {
      return PINCODE_UNKNOWN;
    }
  }

  /** The tracking number the parcel has already, or null. */
  private async existing(shipmentId: string): Promise<CreateShipmentResult | null> {
    const data = obj((await this.call(`/shipments/${encodeURIComponent(shipmentId)}`)).data);
    const awbNumber = text(data.awb);
    return awbNumber ? { awbNumber, courierName: text(data.courier) || "Shiprocket", labelUrl: text(data.label_url) || null, raw: { shipment_id: shipmentId } } : null;
  }

  async createShipment(input: CreateShipmentInput): Promise<CreateShipmentResult> {
    const from = await this.pickup();
    // The same reference returns the same order, so this step can be repeated.
    const order = await this.call("/orders/create/adhoc", {
      order_id: input.shipmentId, order_date: new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 16).replace("T", " "), pickup_location: from.name, comment: `Order ${input.orderNumber}`,
      billing_customer_name: input.customerName, billing_last_name: "", billing_address: input.addressLine, billing_city: input.city, billing_pincode: input.pincode, billing_state: input.state, billing_country: "India",
      billing_email: getSupportEmail(), billing_phone: phoneOf(input.customerPhone), shipping_is_billing: true,
      order_items: itemsOf(input),
      payment_method: input.paymentMethod === "COD" ? "COD" : "Prepaid", sub_total: rupees(input.totalInPaise), ...sizeOf(input),
    });
    const id = text(order.shipment_id);
    if (!id) throw new CourierRefusedError(`Shiprocket: ${text(order.message).slice(0, 200) || "the order was not accepted."}`);
    const booked = (await this.existing(id)) ?? (await this.assign(id, 0));
    // Without a pickup request the parcel is booked all the same; the merchant sees it in Shiprocket.
    await this.call("/courier/generate/pickup", { shipment_id: [Number(id)] }).catch(() => undefined);
    if (booked.labelUrl) return booked;
    const label = await this.call("/courier/generate/label", { shipment_id: [Number(id)] }).catch((): Json => ({}));
    return { ...booked, labelUrl: Number(label.label_created) === 1 ? text(label.label_url) || null : null };
  }

  async createReturn(input: CreateShipmentInput, known: string | null, save: (id: string) => Promise<void>): Promise<CreateShipmentResult> {
    let id = known;
    if (!id) {
      const { address } = await this.pickup();
      const order = await this.call("/orders/create/return", {
        order_id: input.shipmentId, order_date: new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10),
        pickup_customer_name: input.customerName, pickup_address: input.addressLine.slice(0, 190), pickup_city: input.city.slice(0, 30), pickup_state: input.state, pickup_country: "India", pickup_pincode: input.pincode, pickup_phone: phoneOf(input.customerPhone), pickup_email: getSupportEmail(),
        shipping_customer_name: text(address.name) || text(address.pickup_location), shipping_address: `${text(address.address)} ${text(address.address_2)}`.trim().slice(0, 190), shipping_city: text(address.city).slice(0, 30), shipping_state: text(address.state), shipping_country: "India",
        shipping_pincode: text(address.pin_code), shipping_phone: phoneOf(text(address.phone)), order_items: itemsOf(input), payment_method: "PREPAID", sub_total: rupees(input.totalInPaise), ...sizeOf(input),
      });
      id = text(order.shipment_id);
      if (!id) throw new CourierRefusedError(`Shiprocket: ${text(order.message).slice(0, 200) || "the return was not accepted."}`);
      await save(id); // nothing was charged so far, and the next step can now be repeated
    }
    const booked = (await this.existing(id)) ?? (await this.assign(id, 1));
    await this.call("/courier/generate/pickup", { shipment_id: [Number(id)] }).catch(() => undefined);
    return booked;
  }

  /** Costs money when it works, so it is called once and an unclear answer is looked up, never repeated (§7). */
  private async assign(shipmentId: string, isReturn: 0 | 1): Promise<CreateShipmentResult> {
    let body: Json;
    try {
      body = await this.call("/courier/assign/awb", { shipment_id: Number(shipmentId), is_return: isReturn }, 30_000);
    } catch (err) {
      const found = await this.existing(shipmentId).catch(() => null);
      if (found) return found;
      throw err;
    }
    const data = obj(obj(body.response).data);
    const awbNumber = text(data.awb_code);
    if (Number(body.awb_assign_status) === 1 && awbNumber) return { awbNumber, courierName: text(data.courier_name) || "Shiprocket", labelUrl: null, raw: { shipment_id: shipmentId } };
    if (Number(body.status_code) === 350) throw new CourierRefusedError("Add money to your Shiprocket wallet, then try again.");
    const found = await this.existing(shipmentId).catch(() => null);
    if (found) return found;
    throw new CourierRefusedError(`Shiprocket: ${(text(data.awb_assign_error) || text(body.message) || "no courier took this parcel.").slice(0, 200)}`);
  }

  async track(awbNumber: string): Promise<TrackingResult> {
    const data = obj((await this.call(`/courier/track/awb/${encodeURIComponent(awbNumber)}`)).tracking_data);
    if (Number(data.track_status) !== 1) return { status: null, events: [] };
    const events = list(data.shipment_track_activities).flatMap((a) => {
      const at = new Date(`${text(a.date).replace(" ", "T")}+05:30`);
      return Number.isNaN(at.getTime()) ? [] : [{ status: shiprocketStatus(a["sr-status"]), message: (text(a.activity) || text(a["sr-status-label"]) || "Update").slice(0, 300), location: text(a.location).slice(0, 200) || null, at, code: text(a["sr-status"]) || null }];
    });
    return { status: shiprocketStatus(data.shipment_status), events: events.sort((a, b) => a.at.getTime() - b.at.getTime()) };
  }

  async cancel(awbNumber: string): Promise<{ ok: boolean; message: string }> {
    try {
      await this.call("/orders/cancel/shipment/awbs", { awbs: [awbNumber] });
      return { ok: true, message: "Cancelled at Shiprocket." };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : "Shiprocket did not answer." };
    }
  }

  async testConnection(): Promise<{ ok: boolean; message: string }> {
    try {
      const from = await this.pickup();
      const balance = Number(obj((await this.call("/account/details/wallet-balance")).data).balance_amount);
      const low = Number.isFinite(balance) && balance < 100;
      return { ok: true, message: `Connected. Parcels are collected at "${from.name}", pincode ${from.pincode}.${low ? ` Your Shiprocket wallet holds only ₹${balance}: add money before you ship.` : ""}` };
    } catch (err) {
      return { ok: false, message: err instanceof CourierRefusedError ? err.message : "Shiprocket did not answer. Please try again in a few minutes." };
    }
  }
}

export const forgetShiprocketTokensForTests = () => tokens.clear();
