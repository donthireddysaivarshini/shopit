import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { cookieJar, visitStore } from "../lib/request-context";
import { createTwoStoreFixture, type TwoStoreFixture } from "../fixtures/two-stores";

/** Phase 8: AC-CART-01, 02, AC-CHK-01 to 05, AC-GST-02, AC-DISC-01, 02, AC-INV-01, through the real actions. */
const session = vi.hoisted(() => ({ id: "" }));
vi.mock("next/headers", async () => (await import("../lib/request-context")).nextHeadersMock);
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), unstable_cache: (load: unknown) => load }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  },
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
/** Holds one request inside the check of the bag. */
const pause = vi.hoisted(() => ({ until: null as Promise<void> | null, waiting: false }));
vi.mock("@/lib/checkout/bag", async (original) => {
  const real = await original<typeof import("@/lib/checkout/bag")>();
  return {
    ...real,
    checkItems: async (...args: Parameters<typeof real.checkItems>) => {
      if (pause.until) {
        pause.waiting = true;
        await pause.until;
      }
      return real.checkItems(...args);
    },
  };
});
vi.mock("@/lib/auth", () => ({ auth: async () => (session.id ? { user: session } : null) }));

import { acknowledgeBagAction, addToCartAction, applyCouponAction, setCartItemQuantityAction } from "@/lib/actions/cart-actions";
import { checkoutAction, quoteCheckoutAction } from "@/lib/actions/checkout-actions";
import { updateCheckoutSettingsAction } from "@/lib/actions/checkout-settings-actions";
import { saveDiscountAction } from "@/lib/actions/discount-actions";
import { cancelOrderAction, createManualOrderAction } from "@/lib/actions/order-actions";
import { GET as pincodeRoute } from "@/app/api/storefront/[subdomain]/pincode/route";
import { ShiprocketShippingProvider } from "@/lib/shipping/shiprocket";
import { MockShippingProvider } from "@/lib/shipping/mock";
import { getGuestCart } from "@/lib/cart";
import { loadBag } from "@/lib/checkout/bag";
import { InvoiceNotPossibleError, issueInvoice } from "@/lib/gst/invoices";
import { releaseAbandonedCheckouts } from "@/lib/orders/abandoned";
import { resetMemoryRateLimitsForTests } from "@/lib/rate-limit";

const form = (entries: Record<string, string | string[]>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(entries)) for (const one of [v].flat()) fd.append(k, one);
  return fd;
};
/** Cash orders get their invoice when the parcel is packed. */
async function dispatched(storeId: string, orderId: string) {
  if ((await prisma.shipment.count({ where: { orderId } })) === 0) await prisma.shipment.create({ data: { storeId, orderId, provider: "SELF_SHIP", awbNumber: "", courierName: "Own", status: "BOOKED" } });
  return issueInvoice(storeId, orderId);
}
const outcome = (p: Promise<{ error: string | null } | void>) =>
  p.then((r) => `error: ${r?.error}`, (e: Error) => (e.message.startsWith("NEXT_REDIRECT:") ? e.message.slice(14) : Promise.reject(e)));
const none = { error: null };

describe("Bag, checkout and totals", () => {
  let fx: TwoStoreFixture;
  let storeId: string;
  let n = 0;
  const PERSON = { customerName: "Asha Rao", customerEmail: "asha@buyer.test", customerPhone: "98765 43210", addressLine: "12 MG Road", city: "Pune", state: "Maharashtra", pincode: "411001", paymentMethod: "COD" };
  const product = (data: { priceInPaise: number; inventory: number; taxClassKey?: string | null; gstRatePercent?: number; isReturnable?: boolean }, store = storeId) =>
    prisma.product.create({ data: { storeId: store, name: `P${++n}`, slug: `p${n}`, description: "d", hsnCode: "6204", taxClassKey: "APPAREL", ...data } });
  const add = (id: string, quantity = 1, variantId = "") => addToCartAction("x", id, form({ quantity: String(quantity), variantId }));
  const place = (extra: Record<string, string> = {}, key: string = randomUUID()) => outcome(checkoutAction("x", none, form({ ...PERSON, idempotencyKey: key, ...extra })));
  const idIn = (url: string) => url.match(/\/order\/(ord_\w+)\/confirmation/)?.[1] ?? "";
  const order = async (url: string) => prisma.order.findUniqueOrThrow({ where: { id: idIn(url) }, include: { items: true, discountRedemption: true, payments: true, customer: true } });
  const discount = (data: object) => prisma.discount.create({ data: { storeId, code: `D${++n}`, type: "PERCENT", value: 10, ...data } });
  const uses = async (id: string) => {
    const d = await prisma.discount.findUniqueOrThrow({ where: { id }, include: { _count: { select: { redemptions: true } } } });
    return [d.usageCount, d._count.redemptions];
  };

  beforeAll(async () => {
    fx = await createTwoStoreFixture("chk");
    storeId = fx.storeA.id;
    await prisma.store.update({ where: { id: storeId }, data: { freeShippingThresholdInPaise: 99900, flatShippingInPaise: 7900, settings: { checkout: { orderPrefix: "SC-" } } } });
    await prisma.taxSettings.create({ data: { storeId, gstin: "36AAACP1234A1Z5", stateCode: "36" } });
    await prisma.merchantIntegration.createMany({
      data: [
        { storeId, provider: "COD", isEnabled: true, settings: { feeInPaise: 4000, maxOrderInPaise: 1000000 } },
        { storeId, provider: "MOCK", isEnabled: true },
        { storeId: fx.storeB.id, provider: "COD", isEnabled: true },
      ],
    });
  });
  beforeEach(() => {
    cookieJar.clear();
    resetMemoryRateLimitsForTests();
    visitStore(fx.storeA.subdomain);
    session.id = fx.storeA.ownerId;
  });
  afterAll(async () => {
    await prisma.order.deleteMany({ where: { storeId: { in: [storeId, fx.storeB.id] } } });
    await fx.cleanup();
  });

  it("an order carries every number the invoice needs, and the invoice shows the same ones", async () => {
    const p = await product({ priceInPaise: 299900, inventory: 5 });
    const d = await discount({ type: "FIXED", value: 60000 });
    await add(p.id);
    expect((await applyCouponAction("x", ` ${d.code.toLowerCase()} `)).error).toBeNull();
    const o = await order(await place({ expectedTotalInPaise: String(239900 + 4000) }));
    expect(o).toMatchObject({ subtotalInPaise: 299900, discountInPaise: 60000, discountCode: d.code, shippingInPaise: 0, codFeeInPaise: 4000, totalInPaise: 243900, customerPhone: "+919876543210" });
    expect(o.orderNumber).toMatch(/^SC-\d{5}$/);
    // 5%, because the discount brought the piece below ₹2,500 (T5); the COD fee follows the goods.
    expect(o.items[0]).toMatchObject({ gstRatePercentSnapshot: 5, taxInPaise: 11424, discountInPaise: 60000, hsnCodeSnapshot: "6204", slugSnapshot: p.slug });
    expect(o.taxInPaise).toBe(11424 + 190);
    expect(o.payments[0].amountInPaise).toBe(o.totalInPaise);
    expect(o.shippingAddress).toMatchObject({ state: "Maharashtra", stateCode: "27" });

    await prisma.product.update({ where: { id: p.id }, data: { taxClassKey: null, gstRatePercent: 28 } });
    const invoice = await dispatched(storeId, o.id);
    expect(invoice).toMatchObject({ totalInPaise: 243900, igstInPaise: 11614, cgstInPaise: 0, isIntraState: false, taxableInPaise: 243900 - 11614 });
    expect(invoice.lines.reduce((sum, l) => sum + l.totalInPaise, 0)).toBe(243900);

    await add(p.id);
    const shown = await quoteCheckoutAction("x", { paymentMethod: "COD", state: "Telangana" });
    const home = await order(await place({ state: "Telangana", pincode: "500001" }));
    const local = await dispatched(storeId, home.id);
    expect(shown.error === null && shown.quote.tax).toEqual({ totalInPaise: home.taxInPaise, split: { cgstInPaise: local.cgstInPaise, sgstInPaise: local.sgstInPaise, igstInPaise: 0 } });
  });

  it("two clicks make one order, also at the same moment and for the last piece", async () => {
    const p = await product({ priceInPaise: 50000, inventory: 1 });
    await add(p.id);
    const key = randomUUID();
    const urls = await Promise.all([1, 2, 3].map(() => place({}, key)));
    expect(new Set(urls.map(idIn)).size).toBe(1);
    expect(await prisma.order.count({ where: { storeId, idempotencyKey: key } })).toBe(1);
    expect((await prisma.product.findUniqueOrThrow({ where: { id: p.id } })).inventory).toBe(0);
    // The same key in another store is another order.
    visitStore(fx.storeB.subdomain);
    const other = await product({ priceInPaise: 50000, inventory: 1 }, fx.storeB.id);
    await add(other.id);
    expect((await order(await place({}, key))).storeId).toBe(fx.storeB.id);
  });

  it("a slow second click finds the order of the first, although the last piece is gone by then", async () => {
    const p = await product({ priceInPaise: 50000, inventory: 1 });
    await add(p.id);
    const key = randomUUID();
    let release = () => {};
    pause.until = new Promise<void>((resolve) => (release = resolve));
    const slow = place({}, key);
    await vi.waitFor(() => expect(pause.waiting).toBe(true));
    pause.until = null;
    const fast = await place({}, key);
    release();
    expect(idIn(fast)).toMatch(/^ord_/);
    expect(await slow).toBe(fast);
    expect(await prisma.order.count({ where: { storeId, idempotencyKey: key } })).toBe(1);
  });

  it("delivers only where the courier goes, takes cash only where it can, and goes on when it does not answer (AC-SHIP-06)", async () => {
    const p = await product({ priceInPaise: 50000, inventory: 9 });
    await add(p.id);
    const ask = (code: string) => pincodeRoute(new Request(`http://x.test/api/pincode?code=${code}`), { params: Promise.resolve({ subdomain: fx.storeA.subdomain }) }).then((r) => r.json() as Promise<{ state: string; codAvailable: boolean }>);
    expect(await ask("999999")).toMatchObject({ state: "YES" }); // no courier connected: the store delivers itself
    const row = await prisma.merchantIntegration.create({ data: { storeId, provider: "SHIPROCKET", category: "SHIPPING", isEnabled: true, credentialsEnc: "", credentialMask: "" } });
    const answer = vi.spyOn(ShiprocketShippingProvider.prototype, "checkServiceability").mockImplementation((code) => new MockShippingProvider().checkServiceability(code));
    try {
      expect([(await ask("999999")).state, (await ask("56000")).state, (await ask("411001")).state]).toEqual(["NO", "NO", "YES"]);
      expect(await quoteCheckoutAction("x", { pincode: "999999" })).toMatchObject({ delivery: { state: "NO" } });
      expect(await place({ pincode: "999999" })).toMatch(/don't deliver to 999999/);
      answer.mockResolvedValue({ state: "YES", codAvailable: false, estimatedDays: 2, message: "" });
      expect(await place({ pincode: "411002" })).toMatch(/doesn't take cash/);
      const quoted = await quoteCheckoutAction("x", { pincode: "411002" });
      expect(quoted.error === null && quoted.quote.paymentOptions.find((o) => o.provider === "COD")).toMatchObject({ disabled: true });
      answer.mockRejectedValue(new Error("silent"));
      expect((await ask("411003")).state).toBe("UNKNOWN");
      expect(idIn(await place({ pincode: "411003" }))).toMatch(/^ord_/);
      answer.mockResolvedValue({ state: "NO", codAvailable: false, estimatedDays: null, message: "" });
      expect((await ask("411003")).state).toBe("NO"); // "don't know" was not kept
    } finally {
      answer.mockRestore();
      await prisma.merchantIntegration.delete({ where: { id: row.id } });
    }
  });

  it("order numbers of a store have no gaps, and two stores do not share them", async () => {
    const p = await product({ priceInPaise: 50000, inventory: 50 });
    cookieJar.set(`shopit_cart_${storeId}`, `${p.id}..1.`);
    const jar = [...cookieJar];
    const urls: string[] = [];
    await Promise.all(Array.from({ length: 6 }, async () => {
      for (const [k, v] of jar) cookieJar.set(k, v);
      urls.push(await place());
    }));
    const numbers = await Promise.all(urls.filter((u) => idIn(u)).map(async (u) => Number((await order(u)).orderNumber.slice(3))));
    numbers.sort((a, b) => a - b);
    expect(numbers.length).toBeGreaterThan(0);
    expect(numbers.at(-1)! - numbers[0]).toBe(numbers.length - 1);
  });

  it("a changed total, price or stock is shown before anything is ordered", async () => {
    const p = await product({ priceInPaise: 50000, inventory: 5 });
    await add(p.id, 4);
    await prisma.product.update({ where: { id: p.id }, data: { priceInPaise: 60000 } });
    expect(await place({ expectedTotalInPaise: "200000" })).toMatch(/total is now/);
    const store = await prisma.store.findUniqueOrThrow({ where: { id: storeId } });
    await prisma.product.update({ where: { id: p.id }, data: { inventory: 2 } });
    const bag = await loadBag(store);
    expect(bag.notices.join(" ")).toMatch(/only 2 left.*₹500 to ₹600/);
    expect(bag.lines[0].quantity).toBe(2);
    expect(await place()).toMatch(/only 2 left/);
    await acknowledgeBagAction("x");
    expect((await loadBag(store)).notices).toEqual([]);
    await prisma.product.update({ where: { id: p.id }, data: { inventory: 0 } });
    expect((await loadBag(store)).unavailable[0].message).toMatch(/sold out/);
    expect(await place()).toMatch(/sold out/);
    expect(await prisma.order.count({ where: { items: { some: { productId: p.id } } } })).toBe(0);
  });

  it("the bag never takes more than there is or than the store allows", async () => {
    const p = await product({ priceInPaise: 1000, inventory: 50 });
    expect((await add(p.id, 9)).notice).toBeUndefined();
    expect((await add(p.id, 9)).notice).toMatch(/up to 10/);
    expect((await add(p.id, 1)).error).toMatch(/up to 10/);
    const few = await product({ priceInPaise: 1000, inventory: 3 });
    // Two pieces are held by somebody who is paying at this moment.
    await prisma.stockReservation.create({ data: { storeId, orderId: "other", productId: few.id, quantity: 2, expiresAt: new Date(Date.now() + 60_000) } });
    expect((await setCartItemQuantityAction("x", few.id, undefined, form({ quantity: "3" }))).notice).toMatch(/up to 1/);
    expect(await getGuestCart(storeId)).toEqual([{ productId: p.id, quantity: 10, seenPriceInPaise: 1000 }, { productId: few.id, quantity: 1, seenPriceInPaise: 1000 }]);
  });

  it("checks address, phone and method on the server", async () => {
    const p = await product({ priceInPaise: 50000, inventory: 9 });
    await add(p.id);
    for (const [bad, message] of [
      [{ state: "Atlantis" }, /state/i], [{ state: "" }, /state/i], [{ pincode: "011001" }, /pincode/], [{ customerPhone: "12345" }, /10-digit/], [{ customerEmail: "asha" }, /email/], [{ paymentMethod: "RAZORPAY" }, /not configured/],
      [{ paymentMethod: "" }, /not configured/], [{ idempotencyKey: "1" }, /reload/], [{ billingDiffers: "on" }, /Billing address/],
    ] as const) expect(await place(bad as Record<string, string>), JSON.stringify(bad)).toMatch(message);
    const o = await order(await place({ billingDiffers: "on", billing_recipientName: "Asha Traders", billing_addressLine: "9 Market", billing_city: "Goa", billing_state: "Goa", billing_pincode: "403001", customerNote: "not switched on" }));
    expect(o.billingAddress).toMatchObject({ recipientName: "Asha Traders", stateCode: "30" });
    expect(o.customerNote).toBeNull();
    expect(o.customer?.acceptsMarketing).toBe(false);
    await add(p.id);
    expect((await order(await place({ acceptsMarketing: "on" }))).customer?.acceptsMarketing).toBe(true);
  });

  it("COD follows the rules of amount and delivery", async () => {
    const p = await product({ priceInPaise: 600000, inventory: 9 });
    await add(p.id, 2);
    expect(await place()).toMatch(/capped/);
    const rule = await prisma.shippingRule.create({ data: { storeId, name: "Big", minOrderInPaise: 500000, chargeInPaise: 25000, codAllowed: false } });
    await setCartItemQuantityAction("x", p.id, undefined, form({ quantity: "1" }));
    expect(await place()).toMatch(/isn't available/);
    const online = await quoteCheckoutAction("x", { paymentMethod: "MOCK", state: "Telangana" });
    expect(online.error === null && online.quote.totals).toMatchObject({ shippingInPaise: 25000, codFeeInPaise: 0, totalInPaise: 625000 });
    expect(online.error === null && online.quote.tax?.split).toMatchObject({ igstInPaise: 0 });
    await prisma.shippingRule.delete({ where: { id: rule.id } });
  });

  it("limits of a code hold under pressure, and a failed or cancelled order gives its use back", async () => {
    const p = await product({ priceInPaise: 50000, inventory: 90 });
    const d = await discount({ usageLimitTotal: 2 });
    const go = async (i: number, extra = {}) => {
      cookieJar.clear();
      await add(p.id);
      expect((await applyCouponAction("x", d.code)).error).toBeNull();
      return { ...PERSON, idempotencyKey: randomUUID(), customerEmail: `u${i}@buyer.test`, customerPhone: `98765000${10 + i}`, ...extra };
    };
    const first = await order(await outcome(checkoutAction("x", none, form(await go(1)))));
    expect(first.discountRedemption?.customerKey).toBe("u1@buyer.test");
    const rest = [await go(2), await go(3), await go(4)];
    const results = await Promise.all(rest.map((r) => outcome(checkoutAction("x", none, form(r)))));
    expect(await uses(d.id)).toEqual([2, 2]);
    expect(await prisma.order.count({ where: { storeId, discountCode: d.code } })).toBe(2);
    expect(results.filter((r) => idIn(r)).length).toBeGreaterThanOrEqual(1);
    expect((await cancelOrderAction(storeId, first.id, { reason: "Test", restock: true, refund: "NONE" })).ok).toBe(true);
    expect(await uses(d.id)).toEqual([1, 1]);
  });

  it("once per customer counts guests by email and by phone, and first-order codes work for a first order", async () => {
    const p = await product({ priceInPaise: 50000, inventory: 90 });
    const once = await discount({ usageLimitPerCustomer: 1 });
    const buy = async (code: string, who: Record<string, string>) => {
      cookieJar.clear();
      await add(p.id);
      await applyCouponAction("x", code);
      return place(who);
    };
    const me = { customerEmail: "once@buyer.test", customerPhone: "9811111111" };
    expect(idIn(await buy(once.code, me))).not.toBe("");
    expect(await buy(once.code, { ...me, customerPhone: "9822222222" })).toMatch(/already used/);
    expect(await buy(once.code, { ...me, customerEmail: "ONCE2@buyer.test" })).toMatch(/already used/);
    const first = await discount({ customerEligibility: "FIRST_ORDER" });
    expect(await buy(first.code, me)).toMatch(/first order/);
    expect(idIn(await buy(first.code, { customerEmail: "newcomer@buyer.test", customerPhone: "9833333333" }))).not.toBe("");
    expect(await buy("NOPE", { customerEmail: "x1@buyer.test" })).toMatch(/order\/ord_/); // an unknown code is never kept
  });

  it("the better of a code and an automatic discount is used, on the chosen products only", async () => {
    const [cheap, dear] = [await product({ priceInPaise: 50000, inventory: 9 }), await product({ priceInPaise: 100000, inventory: 9 })];
    const auto = await prisma.discount.create({ data: { storeId, code: `AUTO${++n}`, title: "Festive", type: "PERCENT", value: 20, isAutomatic: true, appliesTo: "PRODUCTS", targets: { create: { targetType: "PRODUCT", targetId: dear.id } } } });
    const code = await discount({ value: 5 });
    await add(cheap.id);
    await add(dear.id);
    expect((await applyCouponAction("x", code.code)).notice).toMatch(/Festive/);
    const o = await order(await place());
    expect([o.discountCode, o.discountInPaise]).toEqual([auto.code, 20000]);
    expect(Object.fromEntries(o.items.map((i) => [i.productId, i.discountInPaise]))).toEqual({ [cheap.id]: 0, [dear.id]: 20000 });
    await prisma.discount.update({ where: { id: auto.id }, data: { isActive: false } });
  });

  it("an abandoned payment gives stock and code back, once the time is over", async () => {
    const p = await product({ priceInPaise: 50000, inventory: 1 });
    const d = await discount({ usageLimitTotal: 1 });
    await add(p.id);
    await applyCouponAction("x", d.code);
    const key = randomUUID();
    await place({ paymentMethod: "MOCK" }, key);
    const o = await prisma.order.findUniqueOrThrow({ where: { storeId_idempotencyKey: { storeId, idempotencyKey: key } } });
    expect(o.status).toBe("PENDING_PAYMENT");
    await releaseAbandonedCheckouts();
    expect(await uses(d.id)).toEqual([1, 1]);
    await prisma.stockReservation.updateMany({ where: { orderId: o.id }, data: { expiresAt: new Date(Date.now() - 1) } });
    await releaseAbandonedCheckouts();
    await releaseAbandonedCheckouts();
    expect(await uses(d.id)).toEqual([0, 0]);
    cookieJar.clear();
    expect((await add(p.id)).error).toBeNull();
  });

  it("keeps the return terms with the order, and refuses orders when no way to pay is on", async () => {
    const before = (await prisma.store.findUniqueOrThrow({ where: { id: storeId } })).settings as object;
    await prisma.store.update({ where: { id: storeId }, data: { settings: { ...before, returns: { enabled: true, windowDays: 6, exchangeEnabled: true, exchangeWindowDays: 9, conditions: "With labels." } } } });
    const [normal, never] = [await product({ priceInPaise: 50000, inventory: 9 }), await product({ priceInPaise: 60000, inventory: 9, isReturnable: false })];
    await add(normal.id);
    await add(never.id);
    const o = await order(await place());
    expect(o.returnConditions).toBe("With labels.");
    expect(Object.fromEntries(o.items.map((i) => [i.productId, i.returnTerms]))).toEqual({ [normal.id]: { returnDays: 6, exchangeDays: 9, problemDays: 6 }, [never.id]: { returnDays: null, exchangeDays: 9, problemDays: 6 } });
    await prisma.store.update({ where: { id: storeId }, data: { settings: before } });

    const on = await prisma.merchantIntegration.findMany({ where: { storeId, category: "PAYMENT", isEnabled: true }, select: { id: true } });
    await prisma.merchantIntegration.updateMany({ where: { storeId, category: "PAYMENT" }, data: { isEnabled: false } });
    await add(normal.id);
    expect(await place()).toMatch(/no way to pay is switched on/);
    await prisma.merchantIntegration.updateMany({ where: { id: { in: on.map((i) => i.id) } }, data: { isEnabled: true } });
  });

  it("a free order needs no payment, and prices without GST cannot be ordered", async () => {
    const p = await product({ priceInPaise: 100000, inventory: 9 });
    const d = await discount({ value: 100 });
    await prisma.store.update({ where: { id: storeId }, data: { flatShippingInPaise: 0 } });
    await add(p.id);
    await applyCouponAction("x", d.code);
    expect(await order(await place({ paymentMethod: "" }))).toMatchObject({ totalInPaise: 0, status: "CONFIRMED", paymentStatus: "PAID" });
    await prisma.taxSettings.update({ where: { storeId }, data: { pricesIncludeTax: false } });
    await add(p.id);
    expect(await place()).toMatch(/can't take orders yet/);
    await prisma.taxSettings.update({ where: { storeId }, data: { pricesIncludeTax: true } });
    await prisma.store.update({ where: { id: storeId }, data: { flatShippingInPaise: 7900 } });
  });

  it("without a GST rate no invoice is made until the merchant has chosen one", async () => {
    const p = await product({ priceInPaise: 105000, inventory: 9, taxClassKey: null });
    await add(p.id);
    const o = await order(await place());
    expect(o.items[0]).toMatchObject({ gstRatePercentSnapshot: null, taxInPaise: 0 });
    await expect(dispatched(storeId, o.id)).rejects.toBeInstanceOf(InvoiceNotPossibleError);
    await prisma.product.update({ where: { id: p.id }, data: { gstRatePercent: 5 } });
    expect((await dispatched(storeId, o.id)).lines[0]).toMatchObject({ gstRatePercent: 5, igstInPaise: 5000 });
  });

  it("manual orders use the same calculator, and settings and discounts are checked", async () => {
    const p = await product({ priceInPaise: 105000, inventory: 40 });
    const url = await outcome(createManualOrderAction(storeId, none, form({ ...PERSON, lines: JSON.stringify([{ productId: p.id, quantity: 12 }]), shippingRupees: "105", payment: "PAID", paymentReference: "UPI 123" })));
    const o = await prisma.order.findUniqueOrThrow({ where: { id: url.split("/").pop()! }, include: { items: true } });
    expect(o).toMatchObject({ totalInPaise: 1260000 + 10500, taxInPaise: 60000 + 500, status: "CONFIRMED" });
    expect((await updateCheckoutSettingsAction(storeId, none, form({ orderPrefix: "bad prefix", minOrderRupees: "0", maxPerItem: "10" }))).error).toMatch(/letters/);
    expect((await updateCheckoutSettingsAction(storeId, none, form({ orderPrefix: "KS-", minOrderRupees: "2000", maxPerItem: "2", orderNotes: "on" }))).error).toBeNull();
    expect((await add(p.id, 5)).notice).toMatch(/up to 2/);
    await setCartItemQuantityAction("x", p.id, undefined, form({ quantity: "1" }));
    expect(await place()).toMatch(/smallest order/);
    await setCartItemQuantityAction("x", p.id, undefined, form({ quantity: "2" }));
    expect(await order(await place({ customerNote: "Gift" }))).toMatchObject({ customerNote: "Gift", orderNumber: expect.stringMatching(/^KS-/) });

    const save = (extra: Record<string, string | string[]>, id: string | null = null) => outcome(saveDiscountAction(storeId, id, none, form({ code: "SPRING", type: "PERCENT", value: "10", ...extra })));
    const foreign = await product({ priceInPaise: 1000, inventory: 1 }, fx.storeB.id);
    expect(await save({ value: "0" })).toMatch(/between 1 and 100/);
    expect(await save({ appliesTo: "PRODUCTS", productIds: [foreign.id] })).toMatch(/at least one product/);
    expect(await save({ startsAt: "2027-02-01", expiresAt: "2027-01-01" })).toMatch(/before/);
    expect(await save({ expiresAt: "2027-01-31", usageLimitPerCustomer: "1" })).toMatch(/\/discounts$/);
    const saved = await prisma.discount.findUniqueOrThrow({ where: { storeId_code: { storeId, code: "SPRING" } } });
    expect(saved.expiresAt?.toISOString()).toBe("2027-01-31T18:30:00.000Z");
    expect(await save({}, null)).toMatch(/already exists/);
    await prisma.discount.update({ where: { id: saved.id }, data: { usageCount: 1 } });
    expect(await save({ code: "SUMMER" }, saved.id)).toMatch(/cannot be renamed/);
    session.id = fx.storeB.ownerId;
    await expect(saveDiscountAction(storeId, saved.id, none, form({ code: "SPRING", type: "PERCENT", value: "99" }))).rejects.toThrow("NEXT_NOT_FOUND");
    expect((await prisma.discount.findUniqueOrThrow({ where: { id: saved.id } })).value).toBe(10);
  });
});
