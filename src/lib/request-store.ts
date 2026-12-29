import { headers } from "next/headers";
import { classifyHost } from "@/lib/hosts";
import { isPreviewParam } from "@/lib/preview";
import { getStoreByParam } from "@/lib/store-resolution";
import { storeStatusResponse } from "@/lib/storefront-gate";

export const STORE_UNAVAILABLE = "This store is not available right now. Please try again later.";

/**
 * The store a public server action works on (API-07, SEC-01). It comes from the host the shopper
 * is on. `param` is what the page was rendered with; it is trusted only for the merchant preview,
 * where getStoreByParam checks the membership. A store id sent by the browser is never used.
 *
 * Returns null when there is no such store or it is closed (draft, suspended, paused, maintenance).
 * `path` is the store's internal prefix for revalidatePath().
 */
export async function getActionStore(param: string) {
  if (isPreviewParam(param)) {
    const store = await getStoreByParam(param);
    return store ? { store, storeId: store.id, path: `/storefront/${param}`, isPreview: true } : null;
  }

  const requestHeaders = await headers();
  const host = classifyHost(requestHeaders.get("host"));
  const hostParam =
    host.kind === "store_subdomain"
      ? host.subdomain
      : host.kind === "custom_domain"
        ? `__customdomain__${host.hostname}`
        : null;
  if (!hostParam) return null;

  const store = await getStoreByParam(hostParam);
  if (!store || storeStatusResponse(store)) return null;
  return { store, storeId: store.id, path: `/storefront/${hostParam}`, isPreview: false };
}

/** Caller address for rate limits. The reverse proxy sets the header; the last entry is its own. */
export async function getClientAddress(): Promise<string> {
  const forwarded = (await headers()).get("x-forwarded-for");
  return forwarded?.split(",").at(-1)?.trim() || "unknown";
}
