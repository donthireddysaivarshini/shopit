import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { createTwoStoreFixture, type TwoStoreFixture } from "../fixtures/two-stores";

/** What the merchant tries out stays private, and what the preview shows is what goes live. */
const session = vi.hoisted(() => ({ id: "", email: "o@test.local", name: "O", sessionVersion: 1 }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), unstable_cache: (load: () => unknown) => load }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(`REDIRECT:${url}`); }, notFound: () => { throw new Error("NOT_FOUND"); }, usePathname: () => "/", useRouter: () => ({}) }));
vi.mock("next/headers", async () => (await import("../lib/request-context")).nextHeadersMock);
vi.mock("next/font/local", async () => ({ default: (await import("../lib/fonts-mock")).default }));
vi.mock("@/lib/auth", () => ({ auth: async () => (session.id ? { user: session } : null) }));
vi.mock("@/lib/launch", () => ({ loadReadiness: async () => ({ canGoLive: true, checks: [], score: 100 }) }));

import { publishStoreAction } from "@/lib/actions/onboarding-actions";
import { saveCustomiserDraftAction } from "@/lib/actions/storefront-content-actions";
import { toPreviewParam } from "@/lib/preview";
import { getStoreByParam } from "@/lib/store-resolution";
import { loadThemePage } from "@/lib/themes/page";
import { getThemeDocument, getThemeForEditing, saveThemeDraft } from "@/lib/themes/store-themes";

describe("Draft, preview and live shop", () => {
  let fx: TwoStoreFixture;
  beforeAll(async () => {
    fx = await createTwoStoreFixture("dl");
    for (const id of [fx.storeA.id, fx.storeB.id]) await prisma.storeProfile.create({ data: { storeId: id } });
  });
  beforeEach(() => void (session.id = fx.storeA.ownerId));
  afterAll(() => fx.cleanup());

  const look = (publishNow: boolean) => {
    const fd = new FormData();
    const values = { primaryColor: "#123456", secondaryColor: "#654321", logoUrl: "", heroHeadline: "Tried out", heroSubtext: "Sub", productCardStyle: "DETAILED", announcementEnabled: "on", announcementText: "Sale", publishNow: String(publishNow) };
    Object.entries(values).forEach(([k, v]) => fd.set(k, v));
    return saveCustomiserDraftAction(fx.storeA.id, { error: null, success: null }, fd);
  };
  const live = () => getStoreByParam(fx.storeA.subdomain);
  const preview = () => getStoreByParam(toPreviewParam(fx.storeA.id));

  it("simple templates: a draft changes the preview only, publishing changes the shop", async () => {
    const before = await live();
    expect((await look(false)).error).toBeNull();
    expect(await live()).toMatchObject({ theme: before!.theme, productCardStyle: before!.productCardStyle, announcementEnabled: false, announcementText: null });
    expect(await preview()).toMatchObject({ theme: { primaryColor: "#123456", heroHeadline: "Tried out" }, productCardStyle: "DETAILED", announcementEnabled: true, announcementText: "Sale" });
    expect((await look(true)).error).toBeNull();
    expect(await live()).toMatchObject({ theme: { primaryColor: "#123456" }, productCardStyle: "DETAILED", announcementEnabled: true });
  });

  it("going live for the first time opens the shop with the look of the preview", async () => {
    const id = fx.storeB.id;
    session.id = fx.storeB.ownerId;
    const fashion = await prisma.template.findUniqueOrThrow({ where: { key: "fashion" } });
    await prisma.store.update({ where: { id }, data: { templateId: fashion.id, status: "DRAFT", publishedAt: null } });
    const { document, revision } = await getThemeForEditing(id, "fashion");
    document.settings.colors.primary = "#0f3d3e";
    const saved = await saveThemeDraft({ storeId: id, templateKey: "fashion", userId: session.id }, document, revision);
    const shown = async () => (await getThemeDocument(id, "fashion", "PUBLISHED")).settings.colors.primary;
    expect(await shown()).not.toBe("#0f3d3e");
    expect((await publishStoreAction(id, { error: null, success: null })).error).toBeNull();
    expect(await shown()).toBe("#0f3d3e");

    // The page itself, not only its settings. (The preview also names sections that are still empty.)
    const page = async (param: string) => {
      const { sections, globals } = await loadThemePage((await getStoreByParam(param))!, param, "home");
      return JSON.stringify({ sections: sections.filter((x) => !x.empty), globals }).replaceAll(`"/preview/${id}"`, `"/"`).replaceAll(`/preview/${id}`, "");
    };
    expect(await page(toPreviewParam(id))).toBe(await page(fx.storeB.subdomain));

    // Later drafts wait for "Publish", also when the shop is closed and opened again.
    document.settings.colors.primary = "#aa0000";
    await saveThemeDraft({ storeId: id, templateKey: "fashion", userId: session.id }, document, saved.revision);
    expect((await publishStoreAction(id, { error: null, success: null })).error).toBeNull();
    expect(await shown()).toBe("#0f3d3e");
  });
});
