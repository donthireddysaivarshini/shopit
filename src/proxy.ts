import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import type { NextFetchEvent, NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { classifyHost, isStoreHost } from "@/lib/hosts";
import { toSharedPreviewParam } from "@/lib/preview";
import { isValidPreviewKey, PREVIEW_COOKIE, PREVIEW_LINK_SECONDS } from "@/lib/preview-key";
import { decideRoute } from "@/lib/routing";
import { renewedShopperCookies, shopperCookieOptions } from "@/lib/shopper-auth";
import { buildSecurityHeadersForHost } from "@/lib/security-headers";
import { ADMIN_COOKIE, adminCookieOptions, renewedAdminCookie } from "@/lib/admin-auth";
import { hasSupportCookie, SUPPORT_VIEW_COOKIE } from "@/lib/support-view";
import { getStoreByParam } from "@/lib/store-resolution";
import { checkStorefrontGate, mainAddressRedirect } from "@/lib/storefront-gate";
import { getAppOrigin, getMarketingOrigin, originFromHost } from "@/lib/storefront-url";

/**
 * Host routing. The rules live in decideRoute(); this file only carries them out.
 * Signed-in here means "has a session cookie": the real authorisation happens in the
 * dashboard pages, the server actions and getStoreByParam (preview).
 */
async function handle(req: NextRequest, signedIn: boolean): Promise<Response> {
  const { pathname, search } = req.nextUrl;
  const host = req.headers.get("host") || "";
  const decision = decideRoute({ host, pathname, signedIn });

  const framable = pathname === "/preview" || pathname.startsWith("/preview/");
  const nonce = randomBytes(16).toString("base64");
  const security = buildSecurityHeadersForHost(classifyHost(host), process.env.NODE_ENV, framable, isStoreHost(classifyHost(host)) && /^\/(checkout|account|track)(\/|$)/.test(pathname), nonce);
  const respond = <T extends Response>(response: T): T => {
    for (const header of security) response.headers.set(header.key, header.value);
    return response;
  };
  // Next.js reads the nonce from the policy in the request. What a visitor sends under this name is replaced.
  const forPage = () => {
    const headers = new Headers(req.headers);
    headers.set("Content-Security-Policy", security.find((h) => h.key === "Content-Security-Policy")!.value);
    return { request: { headers } };
  };

  switch (decision.kind) {
    case "not_found":
      return respond(new NextResponse("Not Found", { status: 404 }));

    case "redirect": {
      const origin =
        decision.to === "app"
          ? getAppOrigin()
          : decision.to === "marketing"
            ? getMarketingOrigin()
            : originFromHost(host); // req.nextUrl shows the address behind the reverse proxy
      const target = new URL(decision.path, origin);
      if (decision.path === "/login" && pathname !== "/login") {
        target.searchParams.set("callbackUrl", pathname + search);
      } else {
        target.search = search;
      }
      return respond(NextResponse.redirect(target, decision.status));
    }

    case "rewrite": {
      if (decision.store) {
        const preview = await privatePreview(req, decision.store);
        if (preview instanceof Response) return respond(preview);
        if (preview) {
          const target = req.nextUrl.clone();
          target.pathname = decision.path.replace(`/${decision.store}`, `/${preview}`);
          const response = respond(NextResponse.rewrite(target, forPage()));
          response.headers.set("X-Robots-Tag", "noindex");
          response.headers.set("Cache-Control", "private, no-store");
          return response;
        }
        const closed = await checkStorefrontGate(decision.store);
        if (closed) return respond(closed);
        const moved = await mainAddressRedirect(decision.store, host, req.method, pathname + search);
        if (moved) return respond(moved);
      }
      const target = req.nextUrl.clone();
      target.pathname = decision.path;
      const response = respond(NextResponse.rewrite(target, forPage()));
      if (decision.store) for (const { name, value } of renewedShopperCookies(req.cookies.getAll())) response.cookies.set(name, value, shopperCookieOptions());
      return response;
    }

    default: {
      const response = respond(NextResponse.next(forPage()));
      // Pages only: a sign-out sent in the same moment must not be undone.
      const renewed = req.method === "GET" && /^\/admin(\/|$)/.test(pathname) ? renewedAdminCookie(req.cookies.get(ADMIN_COOKIE)?.value) : null;
      if (renewed) response.cookies.set(ADMIN_COOKIE, renewed.value, adminCookieOptions(renewed.maxAge));
      return response;
    }
  }
}

/**
 * Private preview links (ADR-013 B). "?preview=<key>" becomes a cookie of this host and a clean address;
 * "?preview=exit" removes it. Returns the internal store parameter while the cookie is valid.
 */
async function privatePreview(req: NextRequest, storeParam: string): Promise<Response | string | null> {
  const given = req.nextUrl.searchParams.get("preview");
  const key = given ?? req.cookies.get(PREVIEW_COOKIE)?.value;
  if (!key) return null;

  const store = await getStoreByParam(storeParam);
  const valid = store !== null && isValidPreviewKey(key, store);
  if (given === null) return valid ? toSharedPreviewParam(store.id) : null;

  const clean = new URL(req.nextUrl.pathname, originFromHost(req.headers.get("host") ?? ""));
  if (given !== "exit" && !valid) return new NextResponse("This preview link has ended. Ask for a new one.", { status: 410, headers: { "X-Robots-Tag": "noindex" } });
  const response = NextResponse.redirect(clean, 307);
  if (valid) response.cookies.set(PREVIEW_COOKIE, key, { httpOnly: true, sameSite: "lax", secure: clean.protocol === "https:", path: "/", maxAge: PREVIEW_LINK_SECONDS });
  else response.cookies.delete(PREVIEW_COOKIE);
  return response;
}

/**
 * Auth.js hands its callback a request whose address is replaced by NEXTAUTH_URL. Rewriting from
 * that copy would send every store page to the dashboard host, so handle() always gets the
 * original request, and store hosts skip Auth.js: merchants have no session there.
 */
export default function proxy(req: NextRequest, event: NextFetchEvent) {
  if (isStoreHost(classifyHost(req.headers.get("host")))) return handle(req, false);
  const run = auth((authReq) => handle(req, Boolean(authReq.auth) || (hasSupportCookie(req.cookies.get(SUPPORT_VIEW_COOKIE)?.value) && req.nextUrl.pathname.startsWith("/dashboard/")))) as unknown as (
    req: NextRequest,
    event: NextFetchEvent
  ) => Promise<Response>;
  return run(req, event);
}

export const config = {
  matcher: [
    "/sitemap.xml",
    "/robots.txt",
    "/feeds/google.xml",
    "/order/:path*",
    "/api/orders/:path*",
    "/api/search/:path*",
    "/api/pincode/:path*",
    "/api/review-media/:path*",
    "/api/events/:path*",
    "/storefront/:path*",
    "/api/storefront/:path*",
    "/((?!api|_next/static|_next/image|favicon.ico|.*\\..*).*)",
  ],
};
