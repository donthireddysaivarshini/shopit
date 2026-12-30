import { isSubscriptionEntitledNow } from "@/lib/entitlements";
import { normalizeHost } from "@/lib/hosts";
import { getCanonicalOrigin } from "@/lib/main-address";
import { getStoreByParam } from "@/lib/store-resolution";
import { buildStorefrontStatusResponse, storeNotFoundResponse } from "@/lib/storefront-status";

type GateStore = {
  name: string;
  status: string;
  maintenanceMode: boolean;
  maintenanceMessage: string | null;
  subscription: Parameters<typeof isSubscriptionEntitledNow>[0];
};

/** Stores without a subscription row, or with one still being set up, are not blocked. */
function isStoreEntitled(store: Pick<GateStore, "subscription">): boolean {
  return !store.subscription || store.subscription.status === "PENDING" || isSubscriptionEntitledNow(store.subscription);
}

/** The one rule for "is this store open to the public?", used by the proxy and by checkout. */
export function storeStatusResponse(store: GateStore): Response | null {
  return buildStorefrontStatusResponse({
    storeName: store.name,
    status: store.status,
    maintenanceMode: store.maintenanceMode,
    maintenanceMessage: store.maintenanceMessage,
    subscriptionEntitled: isStoreEntitled(store),
  });
}

/** Null when the store may be shown; otherwise the 404 or 503 page to send. */
export async function checkStorefrontGate(storeParam: string): Promise<Response | null> {
  const store = await getStoreByParam(storeParam);
  return store ? storeStatusResponse(store) : storeNotFoundResponse();
}

/** One main address per store: pages opened on another one go there, with path and query (DD-04). */
export async function mainAddressRedirect(storeParam: string, host: string, method: string, pathAndQuery: string): Promise<Response | null> {
  if ((method !== "GET" && method !== "HEAD") || pathAndQuery.startsWith("/api/")) return null;
  const store = await getStoreByParam(storeParam);
  const main = store && (await getCanonicalOrigin(store));
  // Only the names are compared: a difference in port or protocol must never send somebody in circles.
  return main && new URL(main).hostname !== normalizeHost(host) ? new Response(null, { status: 308, headers: { Location: main + pathAndQuery, "Cache-Control": "no-store" } }) : null;
}
