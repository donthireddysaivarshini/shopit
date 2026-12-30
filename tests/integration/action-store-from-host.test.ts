import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { cookieJar, visitHost, visitStore } from "../lib/request-context";
import { createTwoStoreFixture, type TwoStoreFixture } from "../fixtures/two-stores";

/** Phase 1 (API-07, SEC-01, audit T-04): public actions work on the store of the request host. */
const session = vi.hoisted(() => ({ id: "" }));
vi.mock("next/headers", async () => (await import("../lib/request-context")).nextHeadersMock);
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn() }));
vi.mock("@/lib/auth", () => ({ auth: async () => (session.id ? { user: session } : null) }));

import { addToCartAction } from "@/lib/actions/cart-actions";
import { checkoutAction } from "@/lib/actions/checkout-actions";
import { submitReviewAction } from "@/lib/actions/review-actions";
import { requestShopperEmailCodeAction } from "@/lib/actions/shopper-auth-actions";
import { submitContactMessageAction } from "@/lib/actions/storefront-content-actions";
import { deliverNotification } from "@/lib/notifications/outbox";
import { toPreviewParam } from "@/lib/preview";
import { getActionStore } from "@/lib/request-store";
import { buildShippingAdapter, getStoreShippingAdapter } from "@/lib/shipping/registry";

describe("Public actions take the store from the host", () => {
  let fx: TwoStoreFixture;
  let productA: string;
  const form = (entries: Record<string, string>) => {
    const fd = new FormData();
    Object.entries(entries).forEach(([k, v]) => fd.set(k, v));
    return fd;
  };

  beforeAll(async () => {
    fx = await createTwoStoreFixture("host");
    productA = (
      await prisma.product.create({
        data: { storeId: fx.storeA.id, name: "A", slug: "a", description: "d", priceInPaise: 100, inventory: 5 },
      })
    ).id;
  });
  beforeEach(() => {
    cookieJar.clear();
    session.id = "";
  });
  afterAll(() => fx.cleanup());

  it("ignores the store named by the browser", async () => {
    visitStore(fx.storeB.subdomain);
    // Asking for store A from store B's host works on store B, where the product does not exist.
    expect((await addToCartAction(fx.storeA.subdomain, productA, form({ quantity: "1" }))).error).toBeTruthy();
    expect(cookieJar.size).toBe(0);

    await submitContactMessageAction(fx.storeA.subdomain, { error: null, success: null }, form({ name: "X", email: "x@example.com", message: "Hello there" }));
    expect(await prisma.contactSubmission.count({ where: { storeId: fx.storeA.id } })).toBe(0);
    expect(await prisma.contactSubmission.count({ where: { storeId: fx.storeB.id } })).toBe(1);

    visitStore(fx.storeA.subdomain);
    expect((await addToCartAction("anything", productA, form({ quantity: "1" }))).error).toBeNull();
  });

  it("does nothing on platform hosts and for stores that are closed", async () => {
    for (const host of ["localhost:3000", "no-such-store.localhost:3000", "unknown.example.com"]) {
      visitHost(host);
      expect(await getActionStore(fx.storeA.subdomain), host).toBeNull();
    }
    visitStore(fx.storeA.subdomain);
    for (const data of [{ status: "DRAFT" as const }, { status: "SUSPENDED" as const }, { status: "ACTIVE" as const, maintenanceMode: true }]) {
      await prisma.store.update({ where: { id: fx.storeA.id }, data });
      expect((await addToCartAction("a", productA, form({ quantity: "1" }))).error).toBeTruthy();
      expect((await checkoutAction("a", { error: null }, form({}))).error).toMatch(/not currently accepting/);
      expect((await requestShopperEmailCodeAction("a", { error: null }, form({ email: "x@example.com" }))).error).toBeTruthy();
    }
    await prisma.store.update({ where: { id: fx.storeA.id }, data: { status: "ACTIVE", maintenanceMode: false } });
  });

  it("a preview works for members only and can neither order nor review", async () => {
    visitHost("localhost:3000");
    const param = toPreviewParam(fx.storeA.id);
    expect(await getActionStore(param)).toBeNull();
    session.id = fx.storeB.ownerId;
    expect(await getActionStore(param)).toBeNull();
    session.id = fx.storeA.ownerId;
    expect((await getActionStore(param))?.storeId).toBe(fx.storeA.id);
    expect((await checkoutAction(param, { error: null }, form({}))).error).toMatch(/preview/i);
    const review = await submitReviewAction(productA, param, "a", { error: null }, form({ authorName: "Me", rating: "5", comment: "Great" }));
    expect(review.error).toBeTruthy();
  });

  it("mocks never report success in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DEV_EXPOSE_TOKENS", "");
    vi.stubEnv("RESEND_API_KEY", "");
    try {
      const { id } = await prisma.notificationLog.create({ data: { storeId: fx.storeA.id, eventType: "ORDER_CONFIRMED", channel: "EMAIL", recipient: "b@example.com", status: "QUEUED", attempts: 0, payload: { test: true } } });
      expect(await deliverNotification(id)).toBe("FAILED");
      expect(await prisma.notificationLog.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: "FAILED", sentAt: null, errorMessage: "Email provider is not configured in production." });

      expect(() => buildShippingAdapter("MOCK", {})).toThrow(/disabled in production/);
      await prisma.merchantIntegration.create({
        data: { storeId: fx.storeA.id, provider: "MOCK", category: "SHIPPING", isEnabled: true, credentialsEnc: "", credentialMask: "m" },
      });
      expect((await getStoreShippingAdapter(fx.storeA.id, "MOCK")).providerKey).toBe("SELF_SHIP");
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
