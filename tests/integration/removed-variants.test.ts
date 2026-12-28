import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { createTwoStoreFixture, type TwoStoreFixture } from "../fixtures/two-stores";

/**
 * C0 / N-1 (AC-VAR-01): a variant the merchant removed cannot be seen, added or bought,
 * also from a cart that already holds it, and stays readable in old orders.
 */
const session = vi.hoisted(() => ({ id: "", email: "", name: "Owner", sessionVersion: 1 }));
const jar = vi.hoisted(() => new Map<string, string>());

vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  }),
  headers: async () => new Headers({ host: "demo.localhost:3000" }),
}));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  permanentRedirect: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => (session.id ? { user: session } : null)) }));

import { addToCartAction, setCartItemQuantityAction } from "@/lib/actions/cart-actions";
import { checkoutAction } from "@/lib/actions/checkout-actions";
import { createManualOrderAction } from "@/lib/actions/order-actions";
import { updateProductAction } from "@/lib/actions/product-actions";
import { getGuestCart, mergeGuestCartIntoCustomer, saveGuestCart } from "@/lib/cart";
import { reserveOrDeductStockTx } from "@/lib/inventory";

function form(entries: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(entries)) fd.set(k, v);
  return fd;
}

const SHOPPER = {
  customerName: "Asha Rao",
  customerEmail: "asha@example.com",
  customerPhone: "9876543210",
  addressLine: "12 MG Road",
  city: "Bengaluru",
  pincode: "560001",
  paymentMethod: "COD",
};

describe("C0 N-1: removed variants are not for sale", () => {
  let fx: TwoStoreFixture;
  let storeId: string;
  let productId: string;
  let keptId: string;
  let removedId: string;

  beforeAll(async () => {
    fx = await createTwoStoreFixture("n1");
    storeId = fx.storeA.id;
    const product = await prisma.product.create({
      data: {
        storeId,
        name: "Cotton Kurta",
        slug: `kurta-${randomBytes(3).toString("hex")}`,
        description: "Kurta",
        priceInPaise: 100000,
        inventory: 50,
        variants: {
          create: [
            { title: "Size: M", optionName: "Size", optionValue: "M", priceInPaise: 100000, inventory: 10 },
            { title: "Size: L", optionName: "Size", optionValue: "L", priceInPaise: 100000, inventory: 10, isActive: false },
          ],
        },
      },
      include: { variants: { orderBy: { title: "desc" } } },
    });
    productId = product.id;
    keptId = product.variants.find((v) => v.isActive)!.id;
    removedId = product.variants.find((v) => !v.isActive)!.id;
    await prisma.merchantIntegration.create({
      data: { storeId, provider: "COD", category: "PAYMENT", isEnabled: true, credentialsEnc: "", credentialMask: "COD" },
    });
  });

  beforeEach(() => {
    jar.clear();
    session.id = "";
  });

  afterAll(async () => {
    await prisma.order.deleteMany({ where: { storeId } });
    await fx.cleanup();
  });

  it("refuses to add a removed variant to the bag", async () => {
    const res = await addToCartAction(storeId, "demo", productId, form({ variantId: removedId, quantity: "1" }));
    expect(await getGuestCart(storeId)).toEqual([]);
    expect(res.error).toMatch(/no longer available/i);
  });

  it("refuses a product with options when none was chosen", async () => {
    const res = await addToCartAction(storeId, "demo", productId, form({ quantity: "1" }));
    expect(await getGuestCart(storeId)).toEqual([]);
    expect(res.error).toMatch(/choose/i);
  });

  it("still adds a variant that is for sale", async () => {
    const res = await addToCartAction(storeId, "demo", productId, form({ variantId: keptId, quantity: "2" }));
    expect(res.error).toBeNull();
    expect(await getGuestCart(storeId)).toEqual([{ productId, variantId: keptId, quantity: 2 }]);
  });

  it("does not change the quantity of a removed variant, but allows removing it", async () => {
    await saveGuestCart(storeId, [{ productId, variantId: removedId, quantity: 1 }]);
    await setCartItemQuantityAction(storeId, "demo", productId, removedId, form({ quantity: "3" }));
    expect(await getGuestCart(storeId)).toEqual([{ productId, variantId: removedId, quantity: 1 }]);
    await setCartItemQuantityAction(storeId, "demo", productId, removedId, form({ quantity: "0" }));
    expect(await getGuestCart(storeId)).toEqual([]);
  });

  it.each([
    ["only the removed variant", () => [{ productId, variantId: removedId, quantity: 1 }]],
    ["a mix of removed and available", () => [
      { productId, variantId: removedId, quantity: 1 },
      { productId, variantId: keptId, quantity: 1 },
    ]],
    ["a product line without a chosen option", () => [{ productId, quantity: 1 }]],
  ])("checkout refuses an old bag holding %s and creates no order", async (_label, items) => {
    await saveGuestCart(storeId, items());
    const res = await checkoutAction(storeId, "demo", { error: null }, form(SHOPPER));
    expect(res.error).toMatch(/no longer available|choose/i);
    expect(await prisma.order.count({ where: { storeId } })).toBe(0);
  });

  it("does not merge a removed variant into the customer's bag at login", async () => {
    const customer = await prisma.customer.create({ data: { storeId, phone: "+919800000001", name: "C" } });
    await mergeGuestCartIntoCustomer(storeId, customer.id, [
      { productId, variantId: removedId, quantity: 1 },
      { productId, variantId: keptId, quantity: 1 },
    ]);
    const cart = await prisma.cart.findFirst({ where: { customerId: customer.id }, include: { items: true } });
    expect(cart?.items.map((i) => i.variantId)).toEqual([keptId]);
  });

  it("refuses a removed variant in a manual order", async () => {
    session.id = fx.storeA.ownerId;
    const res = await createManualOrderAction(
      storeId,
      { error: null } as never,
      form({ ...SHOPPER, productId, variantId: removedId, quantity: "1", source: "MANUAL", paymentStatus: "PAID" })
    );
    expect(res.error).toMatch(/no longer available/i);
  });

  it("the stock service refuses a removed variant and another store's product", async () => {
    const attempt = (sId: string, variantId: string) =>
      prisma.$transaction((tx) =>
        reserveOrDeductStockTx(tx, {
          storeId: sId,
          orderId: "ord_none",
          lines: [{ productId, variantId, quantity: 1 }],
          immediateDeduct: true,
        })
      );
    await expect(attempt(storeId, removedId)).rejects.toThrow(/no longer/i);
    await expect(attempt(fx.storeB.id, keptId)).rejects.toThrow(/no longer/i);
    expect((await prisma.productVariant.findUniqueOrThrow({ where: { id: keptId } })).inventory).toBe(10);
  });

  it("saving the product again without the variant keeps it removed, and an old order still shows it", async () => {
    session.id = fx.storeA.ownerId;
    await prisma.order.create({
      data: {
        storeId, orderNumber: `OLD-${Date.now()}`, customerName: "A", customerEmail: "a@example.com",
        customerPhone: "9876543210", shippingAddress: {}, subtotalInPaise: 100000, totalInPaise: 100000,
        items: { create: { productId, variantId: removedId, variantLabelSnapshot: "Size: L", productNameSnapshot: "Cotton Kurta", priceInPaiseSnapshot: 100000, quantity: 1 } },
      },
    });
    const product = await prisma.product.findUniqueOrThrow({ where: { id: productId } });
    await updateProductAction(
      storeId, productId, { error: null } as never,
      form({
        name: product.name, slug: product.slug, description: "Kurta", priceRupees: "1000", inventory: "50",
        variantsJson: JSON.stringify([{ title: "Size: M", optionValues: { Size: "M" }, optionName: "Size", optionValue: "M", priceRupees: 1000, inventory: 10 }]),
      })
    ).catch((e: Error) => { if (!e.message.startsWith("NEXT_REDIRECT")) throw e; });
    const variant = await prisma.productVariant.findUniqueOrThrow({ where: { id: removedId } });
    expect(variant.isActive).toBe(false);
    const item = await prisma.orderItem.findFirstOrThrow({ where: { variantId: removedId } });
    expect(item.variantLabelSnapshot).toBe("Size: L");
  });
});
