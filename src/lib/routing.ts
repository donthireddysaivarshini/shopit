import { classifyHost, isLocalHostname, isStoreHost } from "@/lib/hosts";
import { toPreviewParam } from "@/lib/preview";

/**
 * Decides what one request may reach, from host and path only (ADR-007, C0 N-5 and N-10).
 * Pure, so the whole host × path matrix can be tested without a server.
 */
export type RouteDecision =
  | { kind: "next" }
  | { kind: "not_found" }
  | { kind: "redirect"; to: "app" | "marketing" | "same"; path: string; status: 307 | 308 }
  /** `store` is set for public store hosts, whose status (paused, maintenance, …) must be checked. */
  | { kind: "rewrite"; path: string; store?: string };

const under = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}/`);
const underAny = (path: string, prefixes: string[]) => prefixes.some((p) => under(path, p));

/** Internal addresses. The proxy rewrites to them; nobody may ask for them directly. */
const INTERNAL = ["/storefront", "/api/storefront"];
const APP_PATHS = ["/dashboard", "/login", "/signup", "/forgot-password", "/reset-password", "/preview"];
const SEO_FILES = new Set(["/sitemap.xml", "/robots.txt", "/feeds/google.xml"]);

function storePath(param: string, pathname: string): string {
  if (SEO_FILES.has(pathname)) return `/api/storefront/${param}${pathname}`;

  const invoice = pathname.match(/^\/order\/([^/]+)\/invoice\.pdf$/);
  if (invoice) return `/api/storefront/${param}/orders/${invoice[1]}/invoice`;

  const status = pathname.match(/^\/api\/orders\/([^/]+)\/status$/);
  if (status) return `/api/storefront/${param}/orders/${status[1]}/status`;

  if (pathname === "/api/events") return `/api/storefront/${param}/events`;
  if (pathname === "/api/review-media") return `/api/storefront/${param}/review-media`;
  if (pathname === "/api/pincode") return `/api/storefront/${param}/pincode`;
  if (pathname === "/api/search/suggest") return `/api/storefront/${param}/search/suggest`;

  return `/storefront/${param}${pathname === "/" ? "" : pathname}`;
}

export function decideRoute(input: { host: string; pathname: string; signedIn: boolean }): RouteDecision {
  const { pathname, signedIn } = input;
  const host = classifyHost(input.host);

  if (underAny(pathname, INTERNAL)) return { kind: "not_found" };

  if (isStoreHost(host)) {
    if (underAny(pathname, ["/admin", ...APP_PATHS])) return { kind: "not_found" };
    // Payment simulator pages; they refuse to render in production themselves.
    if (under(pathname, "/dev")) return { kind: "next" };
    const param = host.kind === "store_subdomain" ? host.subdomain : `__customdomain__${host.hostname}`;
    return { kind: "rewrite", path: storePath(param, pathname), store: param };
  }

  // Order files exist on store hosts only.
  if (under(pathname, "/order") || under(pathname, "/api/orders")) return { kind: "not_found" };

  // Shoppers coming from and going to Google; the only pages of the auth host.
  if (under(pathname, "/google")) {
    const open = host.kind === "auth" || isLocalHostname(host.hostname);
    return open && (pathname === "/google/start" || pathname === "/google/callback") ? { kind: "next" } : { kind: "not_found" };
  }
  if (host.kind === "auth" || host.kind === "api") return { kind: "not_found" };

  if (host.kind === "admin") {
    if (pathname === "/") return { kind: "redirect", to: "same", path: "/admin", status: 307 };
    return under(pathname, "/admin") ? { kind: "next" } : { kind: "not_found" };
  }

  const isAppPath = underAny(pathname, APP_PATHS);

  if (host.kind === "marketing" && !isLocalHostname(host.hostname)) {
    if (under(pathname, "/admin")) return { kind: "not_found" };
    return isAppPath ? { kind: "redirect", to: "app", path: pathname, status: 307 } : { kind: "next" };
  }

  if (host.kind === "app") {
    if (under(pathname, "/admin")) return { kind: "not_found" };
    if (pathname === "/") return { kind: "redirect", to: "same", path: "/dashboard", status: 307 };
    if (!isAppPath && !under(pathname, "/dev")) {
      return { kind: "redirect", to: "marketing", path: pathname, status: 307 };
    }
  }

  // App host, or everything on one local host.
  if ((under(pathname, "/dashboard") || under(pathname, "/preview")) && !signedIn) {
    return { kind: "redirect", to: "same", path: "/login", status: 307 };
  }

  const preview = pathname.match(/^\/preview\/([^/]+)(\/.*)?$/);
  if (preview) return { kind: "rewrite", path: storePath(toPreviewParam(preview[1]), preview[2] ?? "/") };
  if (pathname === "/preview") return { kind: "not_found" };

  return { kind: "next" };
}
