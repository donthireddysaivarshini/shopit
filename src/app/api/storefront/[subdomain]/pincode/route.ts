import { NextResponse } from "next/server";
import { allowAttempt, TOO_MANY } from "@/lib/client-limit";
import { prisma } from "@/lib/db";
import { deliveryTo } from "@/lib/shipping/delivery";
import { getStoreByParam } from "@/lib/store-resolution";
import { readOrderingSettings } from "@/lib/store-settings";

export const dynamic = "force-dynamic";

/** "Do you deliver here?" An unclear answer is said to be unclear (AC-SHIP-06). */
export async function GET(request: Request, context: { params: Promise<{ subdomain: string }> }) {
  const store = await getStoreByParam((await context.params).subdomain);
  if (!store) return NextResponse.json({ error: "Store not found" }, { status: 404 });
  if (!(await allowAttempt(`pincode:${store.id}`, { limit: 20, windowSeconds: 600 }))) return NextResponse.json({ error: TOO_MANY }, { status: 429 });
  const code = (new URL(request.url).searchParams.get("code") ?? "").trim();
  const [{ state, codAvailable, estimatedDays, message }, cash] = await Promise.all([deliveryTo(store.id, code, readOrderingSettings(store.settings)), prisma.merchantIntegration.count({ where: { storeId: store.id, provider: "COD", isEnabled: true } })]);
  return NextResponse.json({ state, codAvailable: codAvailable && cash > 0, estimatedDays, message }, { headers: { "Cache-Control": "no-store" } });
}
