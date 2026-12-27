import { NextRequest, NextResponse } from "next/server";
import { getStoreByParam } from "@/lib/store-resolution";
import { isSubscriptionEntitledNow } from "@/lib/entitlements";
import { buildStorefrontStatusResponse } from "@/lib/storefront-status";

/**
 * Lightweight HTTP status probe for edge/proxy/monitoring checks:
 * GET /api/internal/store-status?store=<slug-or-__customdomain__host>
 * Returns genuine 404 (DRAFT/SUSPENDED), 503 + Retry-After (maintenance/paused), or 200 (ACTIVE).
 */
export async function GET(request: NextRequest) {
  const storeParam = (request.nextUrl.searchParams.get("store") ?? "").trim();
  if (!storeParam) {
    return NextResponse.json({ error: "Missing store parameter" }, { status: 400 });
  }

  const store = await getStoreByParam(storeParam);
  if (!store) {
    return new NextResponse("Not Found", {
      status: 404,
      headers: { "Cache-Control": "no-store" },
    });
  }

  const subscriptionEntitled =
    !store.subscription ||
    store.subscription.status === "PENDING" ||
    isSubscriptionEntitledNow(store.subscription);

  const blocked = buildStorefrontStatusResponse({
    storeName: store.name,
    status: store.status,
    maintenanceMode: store.maintenanceMode,
    maintenanceMessage: store.maintenanceMessage,
    isStoreMember: false,
    subscriptionEntitled,
  });

  if (blocked) return blocked;

  return NextResponse.json(
    { ok: true, status: store.status, storeId: store.id },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
