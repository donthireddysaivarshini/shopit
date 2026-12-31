import { prisma } from "@/lib/db";
import type { OrderingSettings } from "@/lib/ordering/hours";

export type PickupPlace = { addressLine: string; city: string; state: string; pincode: string };

/** Where shoppers collect: the address from the store details. Null: pickup is off or the address is not complete. */
export async function pickupAddress(storeId: string, ordering: OrderingSettings): Promise<PickupPlace | null> {
  if (ordering.mode !== "FRESH" || !ordering.pickup) return null;
  return placeOf(await prisma.storeProfile.findUnique({ where: { storeId }, select: { registeredAddress: true, stateName: true } }));
}

export function placeOf(profile: { registeredAddress: unknown; stateName: string | null } | null): PickupPlace | null {
  const { addressLine, city, pincode } = (profile?.registeredAddress ?? {}) as Record<string, unknown>;
  const state = profile?.stateName;
  return typeof addressLine === "string" && typeof city === "string" && typeof pincode === "string" && addressLine && city && pincode && state ? { addressLine, city, state, pincode } : null;
}
