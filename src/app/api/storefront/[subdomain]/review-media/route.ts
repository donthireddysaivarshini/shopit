import { NextResponse } from "next/server";
import { allowAttempt, TOO_MANY } from "@/lib/client-limit";
import { readReviewSettings } from "@/lib/store-settings";
import { getAuthenticatedShopper } from "@/lib/shopper-auth";
import { takeShopperPhoto } from "@/lib/shopper-photo";
import { getStoreByParam } from "@/lib/store-resolution";

/** Reached as /api/review-media on the store's own host: one photo of a signed-in customer. */
export async function POST(request: Request, context: { params: Promise<{ subdomain: string }> }) {
  const store = await getStoreByParam((await context.params).subdomain);
  const shopper = store && (await getAuthenticatedShopper(store.id));
  if (!store || !shopper) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const { enabled, allowPhotos } = readReviewSettings(store.settings);
  if (!enabled || !allowPhotos) return NextResponse.json({ error: "This store does not take photos." }, { status: 403 });
  if (!(await allowAttempt("review-photo", null, { key: shopper.id, limit: 20, windowSeconds: 86_400 }))) return NextResponse.json({ error: TOO_MANY }, { status: 429 });
  return takeShopperPhoto(request, { storeId: store.id, folder: "reviews", alt: "Photo from a customer" });
}
