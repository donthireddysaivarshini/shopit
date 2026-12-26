export function isValidIndianPincode(raw: string): boolean {
  return /^[1-9]\d{5}$/.test(raw.trim());
}

export type ShipmentLifecycleStatus =
  | "PENDING"
  | "LABEL_CREATED"
  | "PICKED_UP"
  | "IN_TRANSIT"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "RTO_INITIATED"
  | "RTO_DELIVERED"
  | "CANCELLED";

const SHIPMENT_TRANSITIONS: Record<ShipmentLifecycleStatus, ReadonlySet<ShipmentLifecycleStatus>> = {
  PENDING: new Set(["LABEL_CREATED", "CANCELLED"]),
  LABEL_CREATED: new Set(["PICKED_UP", "IN_TRANSIT", "CANCELLED"]),
  PICKED_UP: new Set(["IN_TRANSIT", "OUT_FOR_DELIVERY", "RTO_INITIATED"]),
  IN_TRANSIT: new Set(["OUT_FOR_DELIVERY", "DELIVERED", "RTO_INITIATED"]),
  OUT_FOR_DELIVERY: new Set(["DELIVERED", "RTO_INITIATED"]),
  DELIVERED: new Set([]),
  RTO_INITIATED: new Set(["RTO_DELIVERED"]),
  RTO_DELIVERED: new Set([]),
  CANCELLED: new Set([]),
};

export function canTransitionShipmentStatus(
  from: ShipmentLifecycleStatus,
  to: ShipmentLifecycleStatus
): boolean {
  return SHIPMENT_TRANSITIONS[from].has(to);
}

export function validateTrackingUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return null;
    return parsed.toString();
  } catch {
    return null;
  }
}
