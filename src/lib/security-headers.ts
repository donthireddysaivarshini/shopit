import { DEMO_SUBDOMAINS, isDemoStore } from "@/lib/demo-stores";
import { isPlatformHost, type HostClass } from "@/lib/hosts";
import { getAppOrigin, getMarketingOrigin, getStorefrontUrl } from "@/lib/storefront-url";

export type SecurityHeaderEntry = {
  key: string;
  value: string;
};

/**
 * Returns host-class-aware security headers and a baseline CSP (Phase 1 / ADR-026).
 * - Admin/auth/app hosts forbid framing completely (DENY).
 * - Storefront/marketing hosts permit same-origin framing (for theme editor preview).
 * - HSTS uses no includeSubDomains/preload on non-platform hosts.
 */
export function buildSecurityHeadersForHost(
  hostClass: HostClass,
  nodeEnv = process.env.NODE_ENV,
  /** The merchant preview is shown in a frame inside the dashboard, on the same host. */
  allowSameOriginFraming = false,
  /** Checkout and accounts of a store: the browser itself refuses outside scripts (AC-INT-02). */
  ownScriptsOnly = false,
  /** A new random value for each page. Next.js puts it on its own scripts; a script without it does not run (AC-SEC-04). */
  nonce = ""
): SecurityHeaderEntry[] {
  const isStrictPlatformHost =
    !allowSameOriginFraming &&
    (hostClass.kind === "admin" || hostClass.kind === "auth" || hostClass.kind === "app");
  const frameOption = isStrictPlatformHost ? "DENY" : "SAMEORIGIN";
  // The template cards on our own pages show the demo shops in small frames. Every other shop stays closed.
  const isDemo = hostClass.kind === "store_subdomain" && isDemoStore(hostClass.subdomain);
  const frameAncestors = isStrictPlatformHost ? "'none'" : isDemo ? `'self' ${getMarketingOrigin()} ${getAppOrigin()}` : "'self'";
  const demoFrames = hostClass.kind === "marketing" || hostClass.kind === "app" ? ` ${DEMO_SUBDOMAINS.map((name) => getStorefrontUrl(name)).join(" ")}` : "";

  const csp = [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "img-src 'self' data: https:",
    "media-src 'self' https:",
    "font-src 'self' data: https:",
    "style-src 'self' 'unsafe-inline' https:",
    // Outside checkout and accounts, our scripts may load others: the tags a merchant connected, and the Razorpay window.
    `script-src 'self'${nonce ? ` 'nonce-${nonce}'` : ""}${nonce && !ownScriptsOnly ? " 'strict-dynamic'" : ""}${nodeEnv === "production" ? "" : " 'unsafe-eval'"}`,
    "connect-src 'self' https:",
    // Videos in a section of the store design; the address is built from a video id only.
    `frame-src 'self' https://www.youtube-nocookie.com https://api.razorpay.com https://checkout.razorpay.com${demoFrames}`,
    `frame-ancestors ${frameAncestors}`,
  ].join("; ");

  const headers: SecurityHeaderEntry[] = [
    { key: "X-Frame-Options", value: frameOption },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "Content-Security-Policy", value: csp },
    { key: "X-Shopit-Host-Class", value: hostClass.kind },
  ];

  // The dashboard, admin and technical hosts never belong in search results.
  if (isPlatformHost(hostClass) && hostClass.kind !== "marketing") {
    headers.push({ key: "X-Robots-Tag", value: "noindex" });
  }

  if (nodeEnv === "production") {
    headers.push({
      key: "Strict-Transport-Security",
      value: isPlatformHost(hostClass) ? "max-age=63072000; includeSubDomains" : "max-age=63072000",
    });
  }

  return headers;
}
