import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { auth } from "@/lib/auth";

const ROOT_DOMAIN = (process.env.NEXT_PUBLIC_ROOT_DOMAIN || "localhost:3000").split(":")[0];
const RESERVED_HOSTS = new Set([ROOT_DOMAIN, "localhost", "127.0.0.1"]);

// Paths that belong to the root app regardless of which host they're reached
// on (already fully-qualified storefront links, the dashboard, auth pages,
// and the dev-only PhonePe mock) — never rewrite these into the storefront
// namespace, or an already-correct path gets double-prefixed / misrouted.
const GLOBAL_PATH_PREFIXES = [
  "/storefront/",
  "/dashboard",
  "/login",
  "/signup",
  "/forgot-password",
  "/reset-password",
  "/pricing",
  "/terms",
  "/privacy",
  "/refund-policy",
  "/acceptable-use",
  "/contact",
  "/dev/",
];

/**
 * Resolves which store (if any) a request's Host header maps to.
 * Returns null for the root app (marketing/dashboard), a plain slug for
 * *.ROOT_DOMAIN subdomains, or a "__customdomain__<host>" sentinel for a
 * merchant's own linked domain — resolved against Store.customDomain downstream.
 */
function resolveSubdomain(host: string, devStoreParam: string | null): string | null {
  if (devStoreParam) return devStoreParam;

  const hostname = host.split(":")[0];
  if (RESERVED_HOSTS.has(hostname)) return null;

  if (hostname.endsWith(`.${ROOT_DOMAIN}`)) {
    return hostname.slice(0, -(ROOT_DOMAIN.length + 1));
  }

  return `__customdomain__${hostname}`;
}

export default auth((req: NextRequest & { auth?: unknown }) => {
  const url = req.nextUrl;
  const host = req.headers.get("host") || "";
  const devStoreParam = process.env.NODE_ENV !== "production" ? url.searchParams.get("store") : null;
  const subdomain = resolveSubdomain(host, devStoreParam);

  // Storefront pages link to each other with absolute "/storefront/<slug>/..."
  // hrefs (so the dev "?store=" fallback keeps working across navigation).
  // Those, and other root-app paths, are already correctly routed — rewriting
  // them again would double-prefix or misroute them, so only rewrite bare
  // storefront-relative paths (/, /products/x, /cart, ...) here.
  const isGlobalPath = GLOBAL_PATH_PREFIXES.some((prefix) => url.pathname.startsWith(prefix));
  if (subdomain && subdomain !== "www" && !isGlobalPath) {
    const rewriteUrl = new URL(`/storefront/${subdomain}${url.pathname}${url.search}`, req.url);
    return NextResponse.rewrite(rewriteUrl);
  }

  // Optimistic auth gate: JWT cookie presence only, no DB call. The real
  // authorization check happens in the dashboard layout / server actions.
  if (url.pathname.startsWith("/dashboard") && !req.auth) {
    const loginUrl = new URL("/login", req.url);
    loginUrl.searchParams.set("callbackUrl", url.pathname);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
});

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|.*\\..*).*)"],
};
