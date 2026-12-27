import { describe, expect, it } from "vitest";
import { buildStorefrontStatusResponse } from "@/lib/storefront-status";

describe("Phase 1: Genuine HTTP 503 Retry-After and 404 status responses", () => {
  it("returns HTTP 404 for public visitors on DRAFT and SUSPENDED stores", () => {
    const draftPublic = buildStorefrontStatusResponse({
      storeName: "Draft Brand",
      status: "DRAFT",
      maintenanceMode: false,
      isStoreMember: false,
      subscriptionEntitled: true,
    });
    expect(draftPublic?.status).toBe(404);
    expect(draftPublic?.headers.get("Cache-Control")).toBe("no-store");

    const suspended = buildStorefrontStatusResponse({
      storeName: "Suspended Brand",
      status: "SUSPENDED",
      maintenanceMode: false,
      isStoreMember: true,
      subscriptionEntitled: true,
    });
    expect(suspended?.status).toBe(404);
  });

  it("allows store members to preview their own DRAFT store", () => {
    const draftOwner = buildStorefrontStatusResponse({
      storeName: "Draft Brand",
      status: "DRAFT",
      maintenanceMode: false,
      isStoreMember: true,
      subscriptionEntitled: true,
    });
    expect(draftOwner).toBeNull();
  });

  it("returns genuine HTTP 503 with Retry-After header for maintenance and paused stores", async () => {
    const maint = buildStorefrontStatusResponse({
      storeName: "Atelier Verve",
      status: "ACTIVE",
      maintenanceMode: true,
      maintenanceMessage: "Restocking summer edit.",
      isStoreMember: false,
      subscriptionEntitled: true,
    });
    expect(maint?.status).toBe(503);
    expect(maint?.headers.get("Retry-After")).toBe("300");
    expect(maint?.headers.get("Cache-Control")).toBe("no-store");
    expect(await maint?.text()).toContain("Restocking summer edit.");

    const paused = buildStorefrontStatusResponse({
      storeName: "Atelier Verve",
      status: "ACTIVE",
      maintenanceMode: false,
      isStoreMember: false,
      subscriptionEntitled: false,
    });
    expect(paused?.status).toBe(503);
    expect(paused?.headers.get("Retry-After")).toBe("3600");
  });

  it("allows active, entitled stores to render normally", () => {
    expect(
      buildStorefrontStatusResponse({
        storeName: "Live Brand",
        status: "ACTIVE",
        maintenanceMode: false,
        isStoreMember: false,
        subscriptionEntitled: true,
      })
    ).toBeNull();
  });
});
