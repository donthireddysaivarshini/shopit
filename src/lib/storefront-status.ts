import { NextResponse } from "next/server";

export type StoreHttpStatusInput = {
  storeName: string;
  status: string;
  maintenanceMode: boolean;
  maintenanceMessage?: string | null;
  isStoreMember: boolean;
  subscriptionEntitled: boolean;
};

/**
 * Produces genuine HTTP status responses for non-servable storefront states:
 * - 404 for SUSPENDED stores or public visitors accessing DRAFT stores.
 * - 503 with Retry-After: 300 for maintenance mode or paused subscriptions.
 * - null when the request may proceed to normal storefront rendering.
 */
export function buildStorefrontStatusResponse(input: StoreHttpStatusInput): NextResponse | null {
  const status = input.status.toUpperCase();

  if (status === "SUSPENDED") {
    return new NextResponse("Not Found", {
      status: 404,
      headers: { "Cache-Control": "no-store" },
    });
  }

  if (status === "DRAFT" && !input.isStoreMember) {
    return new NextResponse("Not Found", {
      status: 404,
      headers: { "Cache-Control": "no-store" },
    });
  }

  if (input.maintenanceMode && !input.isStoreMember) {
    const message = input.maintenanceMessage?.trim() || "We are updating our store. Please check back shortly.";
    return new NextResponse(`${input.storeName} — Maintenance: ${message}`, {
      status: 503,
      headers: {
        "Retry-After": "300",
        "Cache-Control": "no-store",
        "Content-Type": "text/plain; charset=utf-8",
      },
    });
  }

  if (status === "ACTIVE" && !input.subscriptionEntitled && !input.isStoreMember) {
    return new NextResponse(`${input.storeName} is temporarily paused.`, {
      status: 503,
      headers: {
        "Retry-After": "3600",
        "Cache-Control": "no-store",
        "Content-Type": "text/plain; charset=utf-8",
      },
    });
  }

  return null;
}
