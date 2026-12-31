import { NextResponse } from "next/server";
import { hash, LEAVE_COOKIE, same, takeTicket } from "@/lib/customers/google";
import { safeReturnTo } from "@/lib/customers/return-to";
import { openSession } from "@/lib/customers/session";
import { prisma } from "@/lib/db";
import { clearFlowCookie, readFlowCookie } from "@/lib/flow-cookies";
import { getStoreByParam } from "@/lib/store-resolution";
import { originFromHost } from "@/lib/storefront-url";

export const dynamic = "force-dynamic";

/** Step 4, back on the shop: the code becomes a session of this host. A link sent to somebody else signs nobody in. */
export async function GET(request: Request, context: { params: Promise<{ subdomain: string }> }) {
  const store = await getStoreByParam((await context.params).subdomain);
  if (!store) return new Response("Not found", { status: 404 });
  const origin = originFromHost(request.headers.get("host") ?? "");
  const code = new URL(request.url).searchParams.get("code") ?? "";
  const [left, ticket] = [await readFlowCookie<{ v: string }>(LEAVE_COOKIE), code ? await takeTicket(code).catch(() => null) : null];
  await clearFlowCookie(LEAVE_COOKIE);
  const fits = ticket && left && ticket.storeId === store.id && ticket.origin === origin && same(hash(left.v), ticket.v);
  const customer = fits ? await prisma.customer.findFirst({ where: { id: ticket.customerId, storeId: store.id, status: "ACTIVE", hasAccount: true, deletedAt: null } }) : null;
  if (!customer || !ticket) return NextResponse.redirect(`${origin}/account/login?google=failed`, 303);
  await openSession(store, customer);
  return NextResponse.redirect(origin + safeReturnTo(ticket.returnTo), 303);
}
