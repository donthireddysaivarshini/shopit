import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { createTwoStoreFixture, type TwoStoreFixture } from "../fixtures/two-stores";

/** C0 N-3, N-6, N-7: store address rows, preview access and real HTTP status codes. */
const session = vi.hoisted(() => ({ id: "", email: "o@test.local", name: "O", sessionVersion: 1 }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), unstable_cache: (load: unknown) => load }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  },
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("@/lib/auth", () => ({ auth: async () => (session.id ? { user: session } : null) }));

import { createStoreAction } from "@/lib/actions/store-actions";
import { removeDomainByIdAction, setCustomDomainAction, verifyDomainByIdAction } from "@/lib/actions/domain-actions";
import { toPreviewParam } from "@/lib/preview";
import { checkStorefrontGate } from "@/lib/storefront-gate";
import { loadThemePage } from "@/lib/themes/page";
import { getStoreByParam } from "@/lib/store-resolution";
import { syncStoreHostnames } from "../../scripts/sync-store-hostnames";

describe("Store hosts, status codes and preview", () => {
  let fx: TwoStoreFixture;
  beforeAll(async () => {
    vi.stubEnv("STORE_ROOT_DOMAIN", "");
    fx = await createTwoStoreFixture("sh");
  });
  beforeEach(() => {
    session.id = "";
  });
  afterAll(async () => {
    await fx.cleanup();
  });

  const gate = async (data: object) => {
    await prisma.store.update({ where: { id: fx.storeA.id }, data });
    return (await checkStorefrontGate(fx.storeA.subdomain))?.status ?? 200;
  };

  it("answers 200, 404 and 503 as specified", async () => {
    expect(await gate({ status: "ACTIVE" })).toBe(200);
    expect(await gate({ maintenanceMode: true })).toBe(503);
    expect(await gate({ maintenanceMode: false, status: "SUSPENDED" })).toBe(404);
    expect(await gate({ status: "DRAFT" })).toBe(404);
    expect((await checkStorefrontGate("no-such-store"))?.status).toBe(404);

    await gate({ status: "ACTIVE" });
    const plan = await prisma.plan.findFirstOrThrow();
    await prisma.subscription.create({
      data: { storeId: fx.storeA.id, planId: plan.id, status: "TRIALING", trialEndsAt: new Date(Date.now() - 1000) },
    });
    const closed = await checkStorefrontGate(fx.storeA.subdomain);
    expect(closed?.status).toBe(503);
    expect(closed?.headers.get("Retry-After")).toBeTruthy();
    await prisma.subscription.delete({ where: { storeId: fx.storeA.id } });
  });

  it("shows a draft with unpublished changes to its own members only", async () => {
    await prisma.store.update({
      where: { id: fx.storeA.id },
      data: { status: "DRAFT", draftTheme: { primaryColor: "#123456", secondaryColor: "#111111", logoUrl: "", heroHeadline: "Draft headline", heroSubtext: "Not yet" } },
    });
    const param = toPreviewParam(fx.storeA.id);
    expect(await getStoreByParam(param)).toBeNull();
    session.id = fx.storeB.ownerId;
    expect(await getStoreByParam(param)).toBeNull();
    session.id = fx.storeA.ownerId;
    // What was prepared in the form of the old templates is in the preview, and never at the public address.
    const home = async (at: string) => JSON.stringify((await loadThemePage((await getStoreByParam(at))!, at, "home")).sections);
    expect(await home(param)).toContain("Draft headline");
    expect(await home(fx.storeA.subdomain)).not.toContain("Draft headline");
    await prisma.storeMember.updateMany({ where: { storeId: fx.storeA.id }, data: { isActive: false } });
    expect(await getStoreByParam(param)).toBeNull();
    await prisma.storeMember.updateMany({ where: { storeId: fx.storeA.id }, data: { isActive: true } });
  });

  it("a new store gets its address row, and custom domains never replace or remove it", async () => {
    session.id = fx.storeA.ownerId;
    const template = await prisma.template.findUniqueOrThrow({ where: { key: "minimal" } });
    const subdomain = `sh-new-${Date.now()}`;
    const fd = new FormData();
    fd.set("name", "New Store");
    fd.set("subdomain", subdomain);
    fd.set("templateId", template.id);
    await expect(createStoreAction({ error: null }, fd)).rejects.toThrow("NEXT_REDIRECT");
    const store = await prisma.store.findUniqueOrThrow({ where: { subdomain }, include: { domains: true } });
    expect(store.domains).toMatchObject([{ hostname: `${subdomain}.localhost`, type: "SUBDOMAIN", isPrimary: true, status: "VERIFIED" }]);
    const own = store.domains[0];

    const custom = new FormData();
    custom.set("domain", `shop-${Date.now()}.example.com`);
    expect(await setCustomDomainAction(store.id, { error: null }, custom)).toEqual({ error: null });
    const linked = await prisma.domain.findFirstOrThrow({ where: { storeId: store.id, type: "CUSTOM" } });
    // Typed in is not connected: the store keeps its own address until the domain works.
    expect(linked.isPrimary).toBe(false);
    expect(await prisma.domain.count({ where: { storeId: store.id, isPrimary: true } })).toBe(1);

    await verifyDomainByIdAction(store.id, own.id);
    await removeDomainByIdAction(store.id, own.id);
    expect((await prisma.domain.findUniqueOrThrow({ where: { id: own.id } })).status).toBe("VERIFIED");

    await removeDomainByIdAction(store.id, linked.id);
    expect((await prisma.domain.findUniqueOrThrow({ where: { id: own.id } })).isPrimary).toBe(true);
    await prisma.subscription.deleteMany({ where: { storeId: store.id } });
    await prisma.store.delete({ where: { id: store.id } });
  });

  it("the correction script fixes fixed host names and missing rows, and a second run changes nothing", async () => {
    await prisma.domain.create({
      data: {
        storeId: fx.storeB.id, hostname: `${fx.storeB.subdomain}.wrong.example`, type: "SUBDOMAIN", isPrimary: true,
        status: "VERIFIED", verificationToken: "platform-managed", sslStatus: "ACTIVE",
      },
    });
    const dry = await syncStoreHostnames(false);
    expect(dry.corrected).toBeGreaterThanOrEqual(1);
    expect(dry.created).toBeGreaterThanOrEqual(1);
    await syncStoreHostnames(true);
    const row = await prisma.domain.findFirstOrThrow({ where: { storeId: fx.storeB.id, type: "SUBDOMAIN" } });
    expect(row.hostname).toBe(`${fx.storeB.subdomain}.localhost`);
    expect(await syncStoreHostnames(true)).toEqual({ created: 0, corrected: 0 });
  });
});
