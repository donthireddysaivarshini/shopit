import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { isPreviewParam } from "@/lib/preview";
import { getAuthenticatedShopper } from "@/lib/shopper-auth";
import { getStoreByParam } from "@/lib/store-resolution";
import { getCanonicalOrigin } from "@/lib/storefront-seo";
import { storefrontPath } from "@/lib/storefront-url";

/** For pages of the account: the store and its signed-in customer, or the sign-in page. */
export async function requireShopper(param: string, path: string) {
  const store = await getStoreByParam(param);
  if (!store) notFound();
  const shopper = await getAuthenticatedShopper(store.id);
  if (!shopper) redirect(storefrontPath(param, `/account/login?returnTo=${encodeURIComponent(path)}`));
  return { store, shopper };
}

/**
 * For the sign-in pages. People sign in on the main address of a store only, so there is one session
 * per store. Who is signed in already goes on to the account.
 */
export async function openSignInPage(param: string, path: string) {
  const store = await getStoreByParam(param);
  if (!store) notFound();
  if (!isPreviewParam(param)) {
    const main = new URL(await getCanonicalOrigin(store));
    const host = (await headers()).get("host");
    if (host && host.toLowerCase() !== main.host) redirect(new URL(path, main).href);
  }
  if (await getAuthenticatedShopper(store.id)) redirect(storefrontPath(param, "/account"));
  return store;
}
