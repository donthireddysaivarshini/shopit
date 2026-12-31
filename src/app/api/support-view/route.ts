import { NextResponse } from "next/server";
import { verifyAdminToken } from "@/lib/admin-auth";
import { allowAttempt } from "@/lib/client-limit";
import { prisma } from "@/lib/db";
import { classifyHost, isLocalHostname } from "@/lib/hosts";
import { getAppOrigin } from "@/lib/storefront-url";
import { setSupportViewCookie } from "@/lib/support-view";

export const dynamic = "force-dynamic";

/** Takes over the permission made on the admin host. The key works once, within a minute, on the dashboard host only. */
export async function GET(request: Request) {
  const host = classifyHost(request.headers.get("host"));
  if (host.kind !== "app" && !(host.kind === "marketing" && isLocalHostname(host.hostname))) return new NextResponse("Not Found", { status: 404 });
  const token = verifyAdminToken(new URL(request.url).searchParams.get("key"), "shopit_support_view");
  const session = token && (await prisma.impersonationSession.findFirst({ where: { id: token.sub, expiresAt: { gt: new Date() } } }));
  if (!session || !(await allowAttempt("support-view", null, { key: session.id, limit: 1, windowSeconds: 3600 }))) return new NextResponse("This link has ended. Start the view again.", { status: 410 });
  await setSupportViewCookie(session.id);
  return NextResponse.redirect(`${getAppOrigin()}/dashboard/stores/${session.storeId}`, { status: 303, headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
}
