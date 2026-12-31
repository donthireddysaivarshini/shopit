import { NextResponse } from "next/server";
import { FLOW_SECONDS, googleAddress, hash, openRequest, random, seal, STATE_COOKIE, storeAllowsGoogle } from "@/lib/customers/google";
import { setFlowCookie } from "@/lib/flow-cookies";

export const dynamic = "force-dynamic";

/** Step 2, on the auth host: only a request that a shop of ours sealed goes on to Google. */
export async function GET(request: Request) {
  const asked = openRequest(new URL(request.url).searchParams.get("r"));
  if (!asked || !(await storeAllowsGoogle(asked.storeId))) return new Response("This link has expired. Please go back to the shop and try again.", { status: 400 });
  const { storeId, returnTo, v } = asked;
  const [nonce, verifier] = [random(), random()];
  await setFlowCookie(STATE_COOKIE, { nonce, verifier }, FLOW_SECONDS);
  return NextResponse.redirect(googleAddress(seal("google-state", { storeId, returnTo, v, n: hash(nonce) }), nonce, verifier), 303);
}
