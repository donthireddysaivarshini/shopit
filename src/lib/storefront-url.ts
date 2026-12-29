import { getStoreRootDomain, isLocalHostname, rootDomainWithPort, storeRootDomainWithPort } from "@/lib/hosts";
import { isPreviewParam, isSharedPreviewParam, previewPath, previewStoreId } from "@/lib/preview";

function protocolFor(domain: string): "http" | "https" {
  return isLocalHostname(domain.split(":")[0]) ? "http" : "https";
}

/** Public address of a store. Server only: the store domain is not known to browser code. */
export function getStorefrontUrl(subdomain: string, primaryCustomHostname?: string | null): string {
  if (primaryCustomHostname) {
    return `https://${primaryCustomHostname.toLowerCase()}`;
  }
  return `${protocolFor(getStoreRootDomain())}://${subdomain}.${storeRootDomainWithPort()}`;
}

/** Public origin of the host the visitor used. */
export function originFromHost(host: string): string {
  return `${protocolFor(host)}://${host}`;
}

/** Store address for display, for example "demo.shopit.in". */
export function storefrontHostLabel(subdomain: string): string {
  return `${subdomain}.${storeRootDomainWithPort()}`;
}

/** Dashboard and login. Locally everything runs on one host. */
export function getAppOrigin(): string {
  const root = rootDomainWithPort();
  return protocolFor(root) === "http" ? `http://${root}` : `https://app.${root}`;
}

export function getMarketingOrigin(): string {
  const root = rootDomainWithPort();
  return `${protocolFor(root)}://${root}`;
}

/**
 * Single link helper for storefront navigation. Links are always clean ("/cart"), because a
 * store is only ever served on its own host. Inside the merchant preview they stay in the preview.
 */
export function storefrontPath(subdomainParam: string, path = "/"): string {
  const clean = path.startsWith("/") ? path : `/${path}`;
  // A private link shows the draft on the store's own host, with its usual addresses.
  return isPreviewParam(subdomainParam) && !isSharedPreviewParam(subdomainParam) ? previewPath(previewStoreId(subdomainParam), clean) : clean;
}

/** Link typed in by a merchant: outside addresses stay, inside ones go through storefrontPath. */
export function merchantHref(subdomainParam: string, raw: string): string {
  const value = raw.trim();
  if (/^https?:\/\//i.test(value)) return value;
  if (value.startsWith("//") || !value.startsWith("/")) return storefrontPath(subdomainParam);
  // Links saved before clean addresses existed: /storefront/<store>/pages/about → /pages/about
  const legacy = value.match(/^\/storefront\/[^/]+(\/.*)?$/);
  return storefrontPath(subdomainParam, legacy ? legacy[1] || "/" : value);
}
