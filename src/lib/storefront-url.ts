import { getPlatformRootDomain, getStoreRootDomain } from "@/lib/hosts";

export function getStorefrontUrl(subdomain: string, primaryCustomHostname?: string | null): string {
  if (primaryCustomHostname) {
    return `https://${primaryCustomHostname.toLowerCase()}`;
  }
  const storeRoot = process.env.STORE_ROOT_DOMAIN || process.env.NEXT_PUBLIC_ROOT_DOMAIN || "localhost:3000";
  const hostname = getStoreRootDomain();
  const isLocal = hostname === "localhost" || hostname === "127.0.0.1";
  const protocol = isLocal ? "http" : "https";
  return `${protocol}://${subdomain}.${storeRoot}`;
}

export function getStorefrontDevFallbackUrl(subdomain: string): string {
  const rootDomain = process.env.NEXT_PUBLIC_ROOT_DOMAIN || "localhost:3000";
  const hostname = getPlatformRootDomain();
  const isLocal = hostname === "localhost" || hostname === "127.0.0.1";
  const protocol = isLocal ? "http" : "https";
  return `${protocol}://${rootDomain}?store=${subdomain}`;
}

export function shouldUseInternalStorefrontPrefix(nodeEnv = process.env.NODE_ENV): boolean {
  return nodeEnv !== "production";
}

/**
 * Single link helper for storefront navigation.
 * Returns clean root-relative paths on production store hosts,
 * or /storefront/<slug>/... for local dev/preview fallback routes.
 */
export function storefrontPath(
  subdomainParam: string,
  path = "/",
  useInternalPrefix = shouldUseInternalStorefrontPrefix()
): string {
  const clean = path.startsWith("/") ? path : `/${path}`;
  if (!useInternalPrefix) {
    return clean;
  }
  if (clean === "/") return `/storefront/${subdomainParam}`;
  return `/storefront/${subdomainParam}${clean}`;
}
