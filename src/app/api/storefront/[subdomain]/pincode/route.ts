import { NextResponse } from "next/server";
import { allowAttempt, TOO_MANY } from "@/lib/client-limit";
import { getStoreShippingAdapter } from "@/lib/shipping/registry";
import { getStoreByParam } from "@/lib/store-resolution";

/** "Do you deliver here?" An unclear answer is said to be unclear (AC-SHIP-06). */
export async function GET(request: Request, context: { params: Promise<{ subdomain: string }> }) {
  const store = await getStoreByParam((await context.params).subdomain);
  if (!store) return NextResponse.json({ error: "Store not found" }, { status: 404 });
  if (!(await allowAttempt(`pincode:${store.id}`, { limit: 20, windowSeconds: 600 }))) return NextResponse.json({ error: TOO_MANY }, { status: 429 });
  const query = new URL(request.url).searchParams;
  const { state, codAvailable, estimatedDays, message } = await (await getStoreShippingAdapter(store.id)).checkServiceability((query.get("code") ?? "").trim(), { cod: query.get("cod") === "1" });
  return NextResponse.json({ state, codAvailable, estimatedDays, message }, { headers: { "Cache-Control": "no-store" } });
}
