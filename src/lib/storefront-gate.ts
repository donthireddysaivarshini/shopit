import { isSubscriptionEntitledNow } from "@/lib/entitlements";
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
