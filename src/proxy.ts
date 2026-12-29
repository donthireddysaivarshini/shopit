import { NextResponse } from "next/server";
import type { NextFetchEvent, NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { classifyHost, isStoreHost } from "@/lib/hosts";
import { decideRoute } from "@/lib/routing";
import { buildSecurityHeadersForHost } from "@/lib/security-headers";
import { checkStorefrontGate } from "@/lib/storefront-gate";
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

  const respond = <T extends Response>(response: T): T => {
    const framable = pathname === "/preview" || pathname.startsWith("/preview/");
    for (const header of buildSecurityHeadersForHost(classifyHost(host), process.env.NODE_ENV, framable)) {
      response.headers.set(header.key, header.value);
    }
    return response;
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
        const closed = await checkStorefrontGate(decision.store);
        if (closed) return respond(closed);
      }
      const target = req.nextUrl.clone();
      target.pathname = decision.path;
      return respond(NextResponse.rewrite(target));
    }

    default:
      return respond(NextResponse.next());
  }
}

/**
 * Auth.js hands its callback a request whose address is replaced by NEXTAUTH_URL. Rewriting from
 * that copy would send every store page to the dashboard host, so handle() always gets the
 * original request, and store hosts skip Auth.js: merchants have no session there.
 */
export default function proxy(req: NextRequest, event: NextFetchEvent) {
  if (isStoreHost(classifyHost(req.headers.get("host")))) return handle(req, false);
  const run = auth((authReq) => handle(req, Boolean(authReq.auth))) as unknown as (
    req: NextRequest,
    event: NextFetchEvent
  ) => Promise<Response>;
  return run(req, event);
}

export const config = {
  matcher: [
    "/sitemap.xml",
    "/robots.txt",
    "/feed.xml",
    "/order/:path*",
    "/api/orders/:path*",
    "/api/search/:path*",
    "/storefront/:path*",
    "/api/storefront/:path*",
    "/((?!api|_next/static|_next/image|favicon.ico|.*\\..*).*)",
  ],
};
