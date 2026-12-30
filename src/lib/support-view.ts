import { cookies } from "next/headers";
import { cache } from "react";
import { adminCookieOptions, createAdminToken, verifyAdminToken } from "@/lib/admin-auth";
import { prisma } from "@/lib/db";

/**
 * "View as merchant" (AC-ADM-02): the team sees the dashboard of one store, for 30 minutes at most, with a
 * reason the owner can read. Nothing can be changed, and connections, exports and settings stay closed.
 */
export const SUPPORT_VIEW_COOKIE = "shopit_support_view";
export const SUPPORT_VIEW_MINUTES = 30;
/** The proxy only asks whether the cookie is genuine; pages ask the database. */
export const hasSupportCookie = (raw: string | undefined): boolean => verifyAdminToken(raw, "shopit_support_view") !== null;

export async function setSupportViewCookie(sessionId: string): Promise<void> {
  const age = SUPPORT_VIEW_MINUTES * 60;
  // "lax": the first page is opened by a redirect from the admin host.
  (await cookies()).set(SUPPORT_VIEW_COOKIE, createAdminToken(sessionId, "shopit_support_view", age), { ...adminCookieOptions(age), sameSite: "lax" });
}

/** The running view of this browser, with the store it is for. */
export const getSupportView = cache(async () => {
  let raw: string | undefined;
  try {
    raw = (await cookies()).get(SUPPORT_VIEW_COOKIE)?.value;
  } catch {
    return null; // Outside a request.
  }
  const token = verifyAdminToken(raw, "shopit_support_view");
  if (!token) return null;
  const session = await prisma.impersonationSession.findFirst({ where: { id: token.sub, expiresAt: { gt: new Date() } } });
  if (!session || !(await prisma.adminUser.count({ where: { id: session.adminUserId, isActive: true } }))) return null;
  return session;
});
