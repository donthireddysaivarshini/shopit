import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { classifyHost, isStoreHost, type HostClass } from "@/lib/hosts";
import { buildSecurityHeadersForHost } from "@/lib/security-headers";

function withSecurityHeaders(response: NextResponse, hostClass: HostClass): NextResponse {
  for (const header of buildSecurityHeadersForHost(hostClass)) {
    response.headers.set(header.key, header.value);
  }
  return response;
}

// Platform-only routes that must never render on a merchant store host (ADR-002).
const PLATFORM_ONLY_PREFIXES = [
  "/dashboard",
  "/admin",
  "/pricing",
  "/signup",
  "/forgot-password",
  "/reset-password",
];

// SEO/feed endpoints that rewrite to the storefront API namespace on store hosts.
const STOREFRONT_API_SEO_PATHS = new Set(["/sitemap.xml", "/robots.txt", "/feed.xml"]);

// Already-prefixed internal paths that must never be double-prefixed.
const PASSTHROUGH_PREFIXES = ["/storefront/", "/dev/"];

function resolveStoreParam(host: string, devStoreParam: string | null): string | null {
  if (devStoreParam) return devStoreParam.trim().toLowerCase();

  const hostClass = classifyHost(host);
  if (hostClass.kind === "store_subdomain") {
    return hostClass.subdomain;
  }
  if (hostClass.kind === "custom_domain") {
    return `__customdomain__${hostClass.hostname}`;
  }
  return null;
}

export default auth((req: NextRequest & { auth?: unknown }) => {
  const url = req.nextUrl;
  const host = req.headers.get("host") || "";
  const hostClass = classifyHost(host);
  const devStoreParam = process.env.NODE_ENV !== "production" ? url.searchParams.get("store") : null;
  const storeParam = resolveStoreParam(host, devStoreParam);

  if (storeParam && (isStoreHost(hostClass) || Boolean(devStoreParam))) {
    if (PLATFORM_ONLY_PREFIXES.some((prefix) => url.pathname === prefix || url.pathname.startsWith(`${prefix}/`))) {
      return withSecurityHeaders(new NextResponse("Not Found", { status: 404 }), hostClass);
    }

    if (STOREFRONT_API_SEO_PATHS.has(url.pathname)) {
      const apiUrl = new URL(`/api/storefront/${storeParam}${url.pathname}${url.search}`, req.url);
      return withSecurityHeaders(NextResponse.rewrite(apiUrl), hostClass);
    }

    const isPassthrough = PASSTHROUGH_PREFIXES.some((prefix) => url.pathname.startsWith(prefix));
    if (!isPassthrough) {
      const rewriteUrl = new URL(`/storefront/${storeParam}${url.pathname}${url.search}`, req.url);
      return withSecurityHeaders(NextResponse.rewrite(rewriteUrl), hostClass);
    }

    return withSecurityHeaders(NextResponse.next(), hostClass);
  }

  // Origin separation (ADR-002): block direct /storefront/* browsing on platform hosts in production.
  if (process.env.NODE_ENV === "production" && url.pathname.startsWith("/storefront/")) {
    return withSecurityHeaders(new NextResponse("Not Found", { status: 404 }), hostClass);
  }

  // Optimistic auth gate: JWT cookie presence only, no DB call. The real
  // authorization check happens in the dashboard layout / server actions.
  if (url.pathname.startsWith("/dashboard") && !req.auth) {
    const loginUrl = new URL("/login", req.url);
    loginUrl.searchParams.set("callbackUrl", url.pathname);
    return withSecurityHeaders(NextResponse.redirect(loginUrl), hostClass);
  }

  return withSecurityHeaders(NextResponse.next(), hostClass);
});

export const config = {
  matcher: [
    "/sitemap.xml",
    "/robots.txt",
    "/feed.xml",
    "/((?!api|_next/static|_next/image|favicon.ico|.*\\..*).*)",
  ],
};
