"use server";

import { searchStore, type Hit } from "@/lib/attention";
import { ForbiddenError, requireStorePermission } from "@/lib/dal";

export async function searchDashboardAction(storeId: string, query: string): Promise<Hit[]> {
  try {
    const { role } = await requireStorePermission(storeId, "DASHBOARD_VIEW");
    const q = typeof query === "string" ? query.trim().slice(0, 100) : "";
    return q.length < 2 ? [] : await searchStore(storeId, role, q);
  } catch (err) {
    if (err instanceof ForbiddenError) return [];
    throw err;
  }
}
