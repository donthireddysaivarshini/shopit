import { NextResponse } from "next/server";
import { askGoogle, googleClientOf, hash, makeTicket, openGoogleAccount, openState, same, STATE_COOKIE } from "@/lib/customers/google";
import { prisma } from "@/lib/db";
import { clearFlowCookie, readFlowCookie } from "@/lib/flow-cookies";
import { getCanonicalOrigin } from "@/lib/storefront-seo";

export const dynamic = "force-dynamic";

/** Step 3, the one address Google knows. The shop to go back to comes from the database, never from the request. */
export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const state = openState(query.get("state"));
  const kept = await readFlowCookie<{ nonce: string; verifier: string }>(STATE_COOKIE);
  await clearFlowCookie(STATE_COOKIE);
  const store = state && (await prisma.store.findFirst({ where: { id: state.storeId, status: "ACTIVE" }, select: { id: true, subdomain: true } }));
  if (!state || !store) return new Response("This link has expired. Please go back to the shop and try again.", { status: 400 });
  const origin = await getCanonicalOrigin(store);
  const back = (why: "failed" | "email") => NextResponse.redirect(`${origin}/account/login?returnTo=${encodeURIComponent(state.returnTo)}&google=${why}`, 303);
  const code = query.get("code");
  const client = await googleClientOf(store.id);
  if (!code || !kept || !same(hash(kept.nonce), state.n) || !client) return back("failed");
  try {
    const person = await askGoogle(client, code, kept.nonce, kept.verifier);
    if (!person) return back("failed");
    const customer = await openGoogleAccount(store.id, person);
    if (!customer) return back(person.email_verified ? "failed" : "email");
    const ticket = await makeTicket({ storeId: store.id, customerId: customer.id, origin, v: state.v, returnTo: state.returnTo });
    return NextResponse.redirect(`${origin}/account/auth/callback?code=${ticket}`, 303);
  } catch (err) {
    console.error("[google] sign-in did not finish:", err instanceof Error ? err.message : "unknown error");
    return back("failed");
  }
}
