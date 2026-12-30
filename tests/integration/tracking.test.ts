import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { cookieJar, visitStore } from "../lib/request-context";
import { createTwoStoreFixture, type TwoStoreFixture } from "../fixtures/two-stores";

/** Phase 14: AC-INT-01 (browser part), AC-INT-03, and consent, with the real actions. */
const session = vi.hoisted(() => ({ id: "" }));
vi.mock("next/headers", async () => (await import("../lib/request-context")).nextHeadersMock);
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), unstable_cache: (load: unknown) => load }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(`REDIRECT:${url}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/auth", () => ({ auth: async () => (session.id ? { user: session } : null) }));

import { saveAnalyticsIntegrationAction, takePurchaseEventAction, updatePrivacySettingsAction } from "@/lib/actions/tracking-actions";
import { grantOrderAccess } from "@/lib/order-access";
import { storeMetadata } from "@/lib/storefront-seo";
import { loadTags } from "@/lib/tracking/load";

describe("Outside services of a store", () => {
  let fx: TwoStoreFixture;
  let a: string;
  const save = (provider: string, id: string, isEnabled = true) => saveAnalyticsIntegrationAction(a, { provider: provider as never, id, isEnabled });
  const tags = async () => loadTags(await prisma.store.findUniqueOrThrow({ where: { id: a } }));
  const order = async (over = {}) =>
    prisma.order.create({
      data: {
        storeId: a, orderNumber: `TR-${Math.random().toString(36).slice(2)}`, status: "CONFIRMED", paymentMethod: "COD", paymentStatus: "COD_PENDING", customerName: "Asha Rao", customerEmail: "asha@track.test", customerPhone: "+919800000001", shippingAddress: { city: "Pune" },
        subtotalInPaise: 200000, discountInPaise: 20000, discountCode: "TEN", shippingInPaise: 5000, taxInPaise: 8810, totalInPaise: 185000, items: { create: { productNameSnapshot: "Saree", variantLabelSnapshot: "Red", priceInPaiseSnapshot: 100000, quantity: 2 } }, ...over,
      },
    });

  beforeAll(async () => {
    fx = await createTwoStoreFixture("trk");
    a = fx.storeA.id;
  });
  beforeEach(() => {
    session.id = fx.storeA.ownerId;
    cookieJar.clear();
    visitStore(fx.storeA.subdomain);
  });
  afterAll(async () => {
    await prisma.order.deleteMany({ where: { storeId: a } });
    await fx.cleanup();
  });

  it("takes ids only, never code, and shows them again only when they still fit (AC-INT-03)", async () => {
    for (const [provider, id] of [["GA4", "<script>alert(1)</script>"], ["GA4", "UA-12345-1"], ["GTM", "G-ABC123DEF4"], ["META_PIXEL", "123');alert(1)//"], ["CLARITY", "ab"], ["SEARCH_CONSOLE", 'x"><script>'], ["HOTJAR", "123"]]) {
      expect((await save(provider, id)).error, `${provider} ${id}`).toBeTruthy();
    }
    expect(await prisma.merchantIntegration.count({ where: { storeId: a } })).toBe(0);
    expect(await tags()).toBeNull();
    expect((await save("GA4", " g-abc123def4 ")).error).toBeNull();
    expect((await save("META_PIXEL", "123456789012345")).error).toBeNull();
    const code = "abcDEF_123-456abcDEF_123-456";
    expect((await save("SEARCH_CONSOLE", `<meta name="google-site-verification" content="${code}" />`)).error).toBeNull();
    expect(await storeMetadata(fx.storeA.subdomain)).toMatchObject({ verification: { google: code } });
    await prisma.merchantIntegration.updateMany({ where: { storeId: a, provider: "META_PIXEL" }, data: { publicConfig: { id: "'+alert(1)" } } });
    vi.resetModules();
    expect((await tags())?.ids).toEqual({ GA4: "G-ABC123DEF4" });
    session.id = fx.storeB.ownerId;
    await expect(save("GA4", "G-STOLEN1234")).rejects.toThrow("NOT_FOUND");
  });

  it("asks first unless the owner says otherwise; Tag Manager replaces Analytics; empty disconnects", async () => {
    expect((await tags())?.needsConsent).toBe(true);
    await updatePrivacySettingsAction(a, false);
    expect((await tags())?.needsConsent).toBe(false);
    await updatePrivacySettingsAction(a, true);
    await save("GTM", "GTM-ABC1234");
    expect((await tags())?.ids).toEqual({ GTM: "GTM-ABC1234" });
    await save("GTM", "GTM-ABC1234", false);
    expect((await tags())?.ids).toEqual({ GA4: "G-ABC123DEF4" });
    await save("GTM", "");
    expect(await prisma.merchantIntegration.count({ where: { storeId: a, provider: "GTM" } })).toBe(0);
  });

  it("hands out a purchase once, to its buyer only, without personal details (AC-INT-01)", async () => {
    const take = (id: string) => takePurchaseEventAction(fx.storeA.subdomain, id);
    const o = await order();
    expect(await take(o.id)).toBeNull(); // a stranger
    await grantOrderAccess(a, o.id);
    const both = await Promise.all([take(o.id), take(o.id)]);
    expect(both.filter(Boolean)).toHaveLength(1);
    const event = both.find(Boolean)!;
    expect(event).toMatchObject({ type: "order_placed", orderNumber: o.orderNumber, eventId: `purchase:${o.id}`, valueInPaise: 185000, shippingInPaise: 5000, coupon: "TEN", items: [{ name: "Saree", variant: "Red", priceInPaise: 100000, quantity: 2 }] });
    expect(JSON.stringify(event)).not.toMatch(/asha|98000|pune/i);
    expect(await take(o.id)).toBeNull();
    for (const over of [{ status: "PENDING_PAYMENT" }, { status: "CANCELLED" }, { source: "MANUAL" }, { placedAt: new Date(Date.now() - 80 * 3_600_000) }]) {
      const other = await order(over);
      await grantOrderAccess(a, other.id);
      expect(await take(other.id), JSON.stringify(over)).toBeNull();
    }
    await prisma.merchantIntegration.deleteMany({ where: { storeId: a, provider: { in: ["GA4", "META_PIXEL"] } } });
    const quiet = await order();
    await grantOrderAccess(a, quiet.id);
    expect(await take(quiet.id)).toBeNull();
    expect((await prisma.order.findUniqueOrThrow({ where: { id: quiet.id } })).attribution).toBeNull();
  });
});
