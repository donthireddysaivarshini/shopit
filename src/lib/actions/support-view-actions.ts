"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { auditAdmin } from "@/lib/admin-auth";
import { logActivity } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { getSupportView, SUPPORT_VIEW_COOKIE } from "@/lib/support-view";

/** Ends the view for good; the key in the cookie is worthless afterwards. */
export async function endSupportViewAction(): Promise<void> {
  const view = await getSupportView();
  if (view) {
    await prisma.impersonationSession.update({ where: { id: view.id }, data: { expiresAt: new Date() } });
    await auditAdmin(prisma, view.adminUserId, "SUPPORT_VIEW_ENDED", "Store", view.storeId, { sessionId: view.id });
    await logActivity({ storeId: view.storeId, action: "SUPPORT_VIEW_ENDED", entityType: "Store", entityId: view.storeId });
  }
  (await cookies()).delete(SUPPORT_VIEW_COOKIE);
  redirect("/login");
}
