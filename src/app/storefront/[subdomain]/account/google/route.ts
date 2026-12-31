import { NextResponse } from "next/server";
import { allowAttempt } from "@/lib/client-limit";
import { FLOW_SECONDS, getAuthOrigin, hash, LEAVE_COOKIE, random, seal, storeAllowsGoogle } from "@/lib/customers/google";
import { safeReturnTo } from "@/lib/customers/return-to";
import { setFlowCookie } from "@/lib/flow-cookies";
import { isPreviewParam } from "@/lib/preview";
import { getStoreByParam } from "@/lib/store-resolution";
import { originFromHost } from "@/lib/storefront-url";
import { getCanonicalOrigin } from "@/lib/storefront-seo";

export const dynamic = "force-dynamic";

/** Step 1, on the shop: "Continue with Google". */
export async function GET(request: Request, context: { params: Promise<{ subdomain: string }> }) {
  const { subdomain } = await context.params;
  const store = await getStoreByParam(subdomain);
  if (!store || isPreviewParam(subdomain) || !(await storeAllowsGoogle(store.id))) return new Response("Not found", { status: 404 });
  const returnTo = safeReturnTo(new URL(request.url).searchParams.get("returnTo"));
  const main = await getCanonicalOrigin(store);
  const login = `/account/login?returnTo=${encodeURIComponent(returnTo)}`;
  // People sign in on the main address of a store only; the cookie of this step has to be there too.
  if (originFromHost(request.headers.get("host") ?? "") !== main) return NextResponse.redirect(main + login, 303);
  if (!(await allowAttempt("google-start", { limit: 30, windowSeconds: 600 }))) return NextResponse.redirect(`${main}${login}&google=failed`, 303);
  const v = random();
  await setFlowCookie(LEAVE_COOKIE, { v }, FLOW_SECONDS);
  const start = new URL("/google/start", getAuthOrigin());
  start.searchParams.set("r", seal("google-request", { storeId: store.id, returnTo, v: hash(v) }));
  return NextResponse.redirect(start, 303);
}
