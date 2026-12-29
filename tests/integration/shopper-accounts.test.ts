import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";

// In-memory cookie jar mock for Next.js `cookies()`
const mockCookieJar = new Map<string, string>();
const storeHost = vi.hoisted(() => ({ name: "" }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (mockCookieJar.has(name) ? { name, value: mockCookieJar.get(name)! } : undefined),
    set: (name: string, value: string) => {
      mockCookieJar.set(name, value);
    },
    delete: (name: string) => {
      mockCookieJar.delete(name);
    },
  }),
  headers: async () => new Headers({ host: `${storeHost.name}.localhost:3000` }),
}));

import { getShopperCookieName, createShopperToken, verifyShopperToken } from "@/lib/shopper-auth";
import { mergeGuestCartIntoCustomer, getCustomerCartItems } from "@/lib/cart";
import { mergeGuestWishlistIntoCustomer } from "@/lib/wishlist";
import { previewCouponAction } from "@/lib/actions/shopper-actions";
import { issueOtpChallenge, verifyOtpChallenge } from "@/lib/otp";

describe("Phase 10 Shopper OTP Accounts, Cart & Wishlist Merge (Integration)", () => {
  const suffix = `p10_${Date.now()}`;
  let userId: string;
  let storeAId: string;
  let storeBId: string;
  let prodAId: string;
  let prodBId: string;
  let customerAId: string;

  beforeAll(async () => {
    const template = await prisma.template.findUniqueOrThrow({ where: { key: "minimal" } });
    const user = await prisma.user.create({
      data: { email: `${suffix}@test.local`, name: "P10 Merchant", passwordHash: "x" },
    });
    userId = user.id;

    const [storeA, storeB] = await Promise.all([
      prisma.store.create({
        data: {
          ownerId: userId,
          name: `Store A ${suffix}`,
          subdomain: `${suffix}-a`,
          templateId: template.id,
          theme: template.defaultTheme as object,
          status: "ACTIVE",
        },
      }),
      prisma.store.create({
        data: {
          ownerId: userId,
          name: `Store B ${suffix}`,
          subdomain: `${suffix}-b`,
          templateId: template.id,
          theme: template.defaultTheme as object,
          status: "ACTIVE",
        },
      }),
    ]);
    storeAId = storeA.id;
    storeBId = storeB.id;

    const [prodA, prodB] = await Promise.all([
      prisma.product.create({
        data: { storeId: storeAId, name: "Product A", slug: `prod-a-${suffix}`, description: "A", priceInPaise: 50000, inventory: 10 },
      }),
      prisma.product.create({
        data: { storeId: storeBId, name: "Product B", slug: `prod-b-${suffix}`, description: "B", priceInPaise: 60000, inventory: 10 },
      }),
    ]);
    prodAId = prodA.id;
    prodBId = prodB.id;

    await prisma.discount.createMany({
      data: [
        { storeId: storeAId, code: "SAVE10", type: "PERCENT", value: 10, isActive: true },
        { storeId: storeAId, code: "OLD50", type: "FIXED", value: 5000, isActive: true, expiresAt: new Date(Date.now() - 86400000) },
      ],
    });
  });

  afterAll(async () => {
    mockCookieJar.clear();
    if (storeAId || storeBId) {
      await prisma.otpChallenge.deleteMany({ where: { storeId: { in: [storeAId, storeBId] } } });
      await prisma.store.deleteMany({ where: { id: { in: [storeAId, storeBId] } } });
    }
    if (userId) await prisma.user.deleteMany({ where: { id: userId } });
  });

  it("issues and verifies store-scoped SHOPPER_LOGIN OTP and rejects cross-store verification", async () => {
    const phone = "+919876500101";
    const issued = await issueOtpChallenge({ target: phone, purpose: "SHOPPER_LOGIN", storeId: storeAId });
    expect(issued.ok).toBe(true);
    if (!issued.ok || !issued.devCode) return;

    // Verifying Store A's OTP against Store B MUST fail
    const wrongStore = await verifyOtpChallenge({
      target: phone,
      purpose: "SHOPPER_LOGIN",
      code: issued.devCode,
      storeId: storeBId,
    });
    expect(wrongStore.ok).toBe(false);

    const ok = await verifyOtpChallenge({
      target: phone,
      purpose: "SHOPPER_LOGIN",
      code: issued.devCode,
      storeId: storeAId,
    });
    expect(ok.ok).toBe(true);

    const customer = await prisma.customer.create({
      data: { storeId: storeAId, phone, phoneVerifiedAt: new Date() },
    });
    customerAId = customer.id;

    const tokenA = createShopperToken({ customerId: customer.id, storeId: storeAId, sessionVersion: 1 });
    expect(verifyShopperToken(tokenA, storeAId)?.sub).toBe(customer.id);
    expect(verifyShopperToken(tokenA, storeBId)).toBeNull();
    expect(getShopperCookieName(storeAId)).not.toBe(getShopperCookieName(storeBId));
  });

  it("merges guest cart & wishlist into DB while strictly dropping foreign-store product IDs", async () => {
    // Seed an existing DB cart line on customerA
    const cart = await prisma.cart.create({ data: { storeId: storeAId, customerId: customerAId } });
    await prisma.cartItem.create({
      data: { cartId: cart.id, lineKey: `${prodAId}:base`, productId: prodAId, quantity: 1 },
    });

    // Inject valid Store A product + malicious foreign Store B product in guest cookies
    mockCookieJar.set(
      `shopit_cart_${storeAId}`,
      JSON.stringify([
        { productId: prodAId, quantity: 2 },
        { productId: prodBId, quantity: 5 },
      ])
    );
    mockCookieJar.set(`shopit_wishlist_${storeAId}`, JSON.stringify([prodAId, prodBId]));

    const mergedCartCount = await mergeGuestCartIntoCustomer(storeAId, customerAId);
    expect(mergedCartCount).toBe(1);
    const items = await getCustomerCartItems(storeAId, customerAId);
    expect(items).toEqual([{ productId: prodAId, variantId: undefined, quantity: 3 }]);
    expect(mockCookieJar.has(`shopit_cart_${storeAId}`)).toBe(false);

    const mergedWishCount = await mergeGuestWishlistIntoCustomer(storeAId, customerAId);
    expect(mergedWishCount).toBe(1);
    const wishRows = await prisma.wishlistItem.findMany({ where: { storeId: storeAId, customerId: customerAId } });
    expect(wishRows.map((w) => w.productId)).toEqual([prodAId]);
  });

  it("previews valid, expired, and unknown coupons cleanly", async () => {
    storeHost.name = `${suffix}-a`;
    const product = await prisma.product.findUniqueOrThrow({ where: { id: prodAId } });
    mockCookieJar.set(`shopit_cart_${storeAId}`, JSON.stringify([{ productId: prodAId, quantity: 2 }]));
    // The discount follows the real bag, not a number from the browser.
    const valid = await previewCouponAction("ignored", "save10");
    expect(valid).toEqual({ valid: true, code: "SAVE10", discountInPaise: product.priceInPaise * 0.2, label: "10% off" });

    const expired = await previewCouponAction("ignored", "OLD50");
    expect(expired.valid).toBe(false);

    const missing = await previewCouponAction("ignored", "NOPE");
    expect(missing.valid).toBe(false);
  });
});
