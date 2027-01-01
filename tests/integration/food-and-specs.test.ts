import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { cookieJar, visitStore } from "../lib/request-context";
import { createTwoStoreFixture, type TwoStoreFixture } from "../fixtures/two-stores";

/** Phase 18: choices with a price, kitchen hours, pickup, launches and specifications, through the real actions. */
const session = vi.hoisted(() => ({ id: "" }));
vi.mock("next/headers", async () => (await import("../lib/request-context")).nextHeadersMock);
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), unstable_cache: (load: unknown) => load }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(`NEXT_REDIRECT:${url}`); }, notFound: () => { throw new Error("NEXT_NOT_FOUND"); } }));
vi.mock("@/lib/auth", () => ({ auth: async () => (session.id ? { user: session } : null) }));

import { addToCartAction, getBagAction, removeFromCartAction, setCartItemQuantityAction } from "@/lib/actions/cart-actions";
import { checkoutAction, quoteCheckoutAction } from "@/lib/actions/checkout-actions";
import { addSpecSetAction } from "@/lib/actions/custom-field-actions";
import { deleteChoiceGroupAction, kitchenStepAction, pauseOrdersAction, saveChoiceGroupAction, saveOrderingAction, setDishSoldOutAction, setOptionAvailableAction, type OrderingInput } from "@/lib/actions/food-actions";
import { createManualOrderAction } from "@/lib/actions/order-actions";
import { createProductAction } from "@/lib/actions/product-actions";
import { notifyMeAction } from "@/lib/actions/shop-actions";
import { getGuestCart, MAX_CART_LINES } from "@/lib/cart";
import { getListing } from "@/lib/catalog/listing-data";
import { parseListingParams } from "@/lib/catalog/listing";
import { findProductCards } from "@/lib/catalog/product-cards";
import { loadProductPage } from "@/lib/catalog/product-page";
import { loadBag } from "@/lib/checkout/bag";
import { queueAvailableEmails } from "@/lib/notifications/available";
import { renderStoreEmail } from "@/lib/notifications/render";
import { loadKitchen } from "@/lib/ordering/kitchen";
import { resetMemoryRateLimitsForTests } from "@/lib/rate-limit";
import { productReport } from "@/lib/reports/reports";

const form = (entries: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(entries)) fd.set(k, v);
  return fd;
};
const allDay = () => Array.from({ length: 7 }, () => [{ from: "00:00", to: "23:59" }, { from: "23:59", to: "00:00" }]);
const OPEN: OrderingInput = { mode: "FRESH", delivery: true, pickup: true, hours: allDay(), prepMinutes: 30, daysAhead: 1, pincodes: "", fssai: "" };

describe("Food to order and technical products", () => {
  let fx: TwoStoreFixture;
  let a: string;
  let pizza: string;
  let sizes: Record<string, string>;
  const option: Record<string, string> = {};
  const PERSON = { customerName: "Asha Rao", customerEmail: "asha@buyer.test", customerPhone: "98765 43210", paymentMethod: "COD" };
  const HOME = { addressLine: "12 MG Road", city: "Hyderabad", state: "Telangana", pincode: "500033" };
  const store = () => prisma.store.findUniqueOrThrow({ where: { id: a } });
  const add = (values: { size?: string; options?: string[]; note?: string; quantity?: number; product?: string }) =>
    addToCartAction("x", values.product ?? pizza, form({ quantity: String(values.quantity ?? 1), variantId: values.product ? "" : sizes[values.size ?? "Regular"], optionIds: (values.options ?? ["Classic"]).map((n) => option[n] ?? n).join(","), note: values.note ?? "" }));
  const place = (extra: Record<string, string>) =>
    checkoutAction("x", { error: null }, form({ ...PERSON, idempotencyKey: randomUUID(), ...extra })).then((r) => ({ error: r.error, order: "" }), (e: Error) => ({ error: null, order: e.message.match(/\/order\/(ord_\w+)\//)?.[1] ?? e.message }));

  beforeAll(async () => {
    fx = await createTwoStoreFixture("food");
    a = fx.storeA.id;
    await prisma.merchantIntegration.createMany({ data: [a, fx.storeB.id].map((storeId) => ({ storeId, provider: "COD", isEnabled: true })) });
    await prisma.storeProfile.upsert({ where: { storeId: a }, create: { storeId: a, stateName: "Telangana", stateCode: "36", registeredAddress: { addressLine: "1 Oven Street", city: "Hyderabad", pincode: "500001" } }, update: { stateName: "Telangana", stateCode: "36", registeredAddress: { addressLine: "1 Oven Street", city: "Hyderabad", pincode: "500001" } } });
    const plan = await prisma.plan.findFirstOrThrow({ where: { key: "pro" } });
    await prisma.subscription.upsert({ where: { storeId: a }, create: { storeId: a, planId: plan.id, status: "ACTIVE", provider: "MANUAL", currentPeriodEnd: new Date("2099-12-31") }, update: { planId: plan.id, status: "ACTIVE", currentPeriodEnd: new Date("2099-12-31") } });
    await prisma.store.update({ where: { id: a }, data: { flatShippingInPaise: 4000, freeShippingThresholdInPaise: 0 } });
    const p = await prisma.product.create({
      data: {
        storeId: a, name: "Garden Pizza", slug: "garden-pizza", description: "d", priceInPaise: 24900, trackInventory: true, inventory: 0,
        variants: { create: [["Regular", 24900, 3], ["Large", 64900, 5]].map(([title, price, inventory], sortOrder) => ({ title: String(title), optionName: "Size", optionValue: String(title), optionValues: { Size: title }, priceInPaise: Number(price), inventory: Number(inventory), sortOrder })) },
      }, include: { variants: true },
    });
    pizza = p.id;
    sizes = Object.fromEntries(p.variants.map((v) => [v.title, v.id]));
    session.id = fx.storeA.ownerId;
    const crust = await saveChoiceGroupAction(a, { name: "Crust", min: 1, max: 1, productIds: [pizza], options: [{ name: "Classic", priceRupees: 0, isDefault: true }, { name: "Cheese burst", priceRupees: 99 }] });
    const extra = await saveChoiceGroupAction(a, { name: "Toppings", min: 0, max: 2, productIds: [pizza], options: ["Olives", "Corn", "Paneer"].map((name, i) => ({ name, priceRupees: 40 + i * 10 })) });
    expect([crust.error, extra.error]).toEqual([null, null]);
    for (const o of await prisma.modifierOption.findMany({ where: { group: { storeId: a } } })) option[o.name] = o.id;
  });
  beforeEach(() => {
    cookieJar.clear();
    resetMemoryRateLimitsForTests();
    visitStore(fx.storeA.subdomain);
    session.id = fx.storeA.ownerId;
  });
  afterAll(async () => {
    await prisma.order.deleteMany({ where: { storeId: { in: [a, fx.storeB.id] } } });
    await prisma.subscription.deleteMany({ where: { storeId: a } });
    await fx.cleanup();
  });

  /** Somebody else's store answers as if it did not exist. */
  const refusal = (p: Promise<{ error: string | null }>) => p.then((r) => r.error, (e: Error) => e.message);

  it("the server prices the choices, and the same pizza with other toppings is another line of one stock", async () => {
    expect((await add({ options: ["Classic", "Olives"] })).error).toBeNull();
    expect((await add({ options: ["Olives", "Classic"] })).error).toBeNull(); // the order of the ids means nothing
    expect((await add({ options: ["Cheese burst"], note: "  well\ndone " })).error).toBeNull();
    const bag = await loadBag(await store());
    expect(bag.lines.map((l) => [l.label, l.quantity, l.unitPriceInPaise, l.note])).toEqual([["Regular, Classic, Olives", 2, 28900, null], ["Regular, Cheese burst", 1, 34800, "well done"]]);
    // Three regular bases are all there is, whatever is on them.
    expect((await add({ options: ["Classic"] })).error).toMatch(/sold out/);
    const second = bag.lines[1];
    expect((await setCartItemQuantityAction("x", pizza, sizes.Regular, form({ quantity: "2", optionIds: second.optionIds.join(","), note: second.note! }))).notice).toMatch(/up to 1/);
    await removeFromCartAction("x", pizza, sizes.Regular, form({ optionIds: second.optionIds.join(","), note: second.note! }));
    expect((await loadBag(await store())).lines.map((l) => l.quantity)).toEqual([2]);
  });

  it("refuses choices that are missing, too many, off today, or of another store", async () => {
    expect((await add({ options: [] })).error).toBe("Please choose: Crust.");
    expect((await add({ options: ["Classic", "Olives", "Corn", "Paneer"] })).error).toMatch(/up to 2/);
    expect((await add({ options: ["Classic", "ffffffffffff"] })).error).toMatch(/no longer offered/);
    session.id = fx.storeB.ownerId;
    expect((await saveChoiceGroupAction(fx.storeB.id, { name: "Foreign", min: 0, max: 1, options: [{ name: "Theirs", priceRupees: 0 }] })).error).toBeNull();
    const theirs = await prisma.modifierOption.findFirstOrThrow({ where: { group: { storeId: fx.storeB.id } }, include: { group: true } });
    expect((await add({ options: ["Classic", theirs.id] })).error).toMatch(/no longer offered/);
    // Store B cannot touch the choices or dishes of store A, by any way in.
    const mine = await prisma.modifierGroup.findFirstOrThrow({ where: { storeId: a, name: "Crust" } });
    expect(await refusal(saveChoiceGroupAction(a, { id: mine.id, name: "X", min: 0, max: 1, options: [{ name: "x", priceRupees: 0 }] }))).toBe("NEXT_NOT_FOUND");
    expect((await saveChoiceGroupAction(fx.storeB.id, { id: mine.id, name: "X", min: 0, max: 1, options: [{ name: "x", priceRupees: 0 }] })).error).toMatch(/no longer exists/);
    expect((await saveChoiceGroupAction(fx.storeB.id, { id: theirs.groupId, name: "Foreign", min: 0, max: 1, productIds: [pizza], options: [{ name: "x", priceRupees: 0 }] })).error).toMatch(/no longer exists/);
    await deleteChoiceGroupAction(fx.storeB.id, mine.id);
    await setOptionAvailableAction(fx.storeB.id, option.Olives, false);
    expect((await setDishSoldOutAction(fx.storeB.id, pizza, true)).error).toMatch(/no longer exists/);
    expect(await prisma.modifierGroup.count({ where: { id: mine.id, name: "Crust" } })).toBe(1);
    expect((await prisma.modifierOption.findUniqueOrThrow({ where: { id: option.Olives } })).isAvailable).toBe(true);
    session.id = fx.storeA.ownerId;
    await setOptionAvailableAction(a, option.Olives, false);
    expect((await add({ options: ["Classic", "Olives"] })).error).toBe("Olives is not available right now.");
    await setOptionAvailableAction(a, option.Olives, true);
  });

  it("the bag at the side shows this shop's bag with today's prices", async () => {
    await add({ size: "Large", options: ["Classic", "Corn"] });
    const view = await getBagAction("x");
    expect(view).toMatchObject({ itemsInPaise: 69900, hasProblems: false, lines: [{ name: "Garden Pizza", label: "Large, Classic, Corn", quantity: 1, unitPriceInPaise: 69900 }] });
    visitStore(fx.storeB.subdomain);
    expect(await getBagAction("x")).toEqual({ lines: [], itemsInPaise: 0, hasProblems: false });
  });

  it("a guest's bag never outgrows its cookie", async () => {
    let refused: string | null = null;
    for (let i = 0; i < MAX_CART_LINES && !refused; i++) refused = (await add({ size: "Large", options: ["Cheese burst", "Olives", "Paneer"], note: `${i} ${"please ".repeat(18)}` })).error;
    expect(refused).toMatch(/bag is full|sold out/);
    expect([...cookieJar.values()].every((v) => v.length < 4000)).toBe(true);
    expect((await getGuestCart(a)).length).toBeGreaterThan(3);
  });

  it("takes a pickup order with a time, and the kitchen brings it to the end", async () => {
    expect((await saveOrderingAction(a, OPEN)).error).toBeNull();
    await add({ size: "Large", options: ["Cheese burst", "Paneer"], note: "cut in 8" });
    const slot = await import("@/lib/ordering/hours").then(async (h) => h.timeSlots((await import("@/lib/store-settings")).readOrderingSettings((await store()).settings))[3]);
    const quote = await quoteCheckoutAction("x", { paymentMethod: "COD", fulfilment: "PICKUP", scheduledFor: slot.toISOString() });
    expect(quote.error === null && [quote.quote.totals.shippingInPaise, quote.quote.totals.totalInPaise, quote.quote.blocked, quote.quote.paymentOptions[0].label]).toEqual([0, 80800, null, "Pay when you collect"]);
    const { order: id, error } = await place({ fulfilment: "PICKUP", scheduledFor: slot.toISOString() });
    expect(error).toBeNull();
    const order = await prisma.order.findUniqueOrThrow({ where: { id }, include: { items: true } });
    expect(order).toMatchObject({ fulfilmentType: "PICKUP", scheduledFor: slot, totalInPaise: 80800, shippingInPaise: 0, status: "CONFIRMED" });
    expect(order.shippingAddress).toMatchObject({ addressLine: "1 Oven Street", state: "Telangana" });
    expect(order.items[0]).toMatchObject({ variantLabelSnapshot: "Large, Cheese burst, Paneer", priceInPaiseSnapshot: 80800, note: "cut in 8", modifiersSnapshot: [{ group: "Crust", name: "Cheese burst", priceInPaise: 9900 }, { group: "Toppings", name: "Paneer", priceInPaise: 6000 }] });

    expect((await loadKitchen(a))[0]).toMatchObject({ id, column: "NEW", pickup: true, toPay: true, items: [{ variant: "Large", note: "cut in 8" }] });
    expect((await kitchenStepAction(a, id, "ON_THE_WAY")).error).toMatch(/collects/);
    session.id = fx.storeB.ownerId;
    expect(await refusal(kitchenStepAction(a, id, "READY"))).toBe("NEXT_NOT_FOUND");
    expect((await kitchenStepAction(fx.storeB.id, id, "READY")).error).toBe("Order not found.");
    session.id = fx.storeA.ownerId;
    expect([await kitchenStepAction(a, id, "READY"), await kitchenStepAction(a, id, "READY")].map((r) => r.error)).toEqual([null, null]);
    expect((await loadKitchen(a))[0].column).toBe("READY");
    expect(await prisma.notificationLog.count({ where: { orderId: id, eventType: "ORDER_READY" } })).toBe(1);
    expect((await kitchenStepAction(a, id, "DONE")).error).toBeNull();
    expect((await prisma.order.findUniqueOrThrow({ where: { id } })).status).toBe("DELIVERED");
    expect(await loadKitchen(a)).toEqual([]);
    // Reports count the pizza, not each mix of toppings.
    const day = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Kolkata" });
    expect((await productReport(a, { from: day, to: day } as never, 5)).map((r) => [r.name, r.variant])).toEqual([["Garden Pizza", "Large"]]);
  });

  it("staff take the same pizza by phone, with the same rules", async () => {
    const order = (optionIds: string[]) => createManualOrderAction(a, { error: null }, form({ ...PERSON, ...HOME, payment: "COD", source: "MANUAL", lines: JSON.stringify([{ productId: pizza, variantId: sizes.Large, quantity: 1, optionIds, note: "less salt" }]) })).then((r) => r.error, (e: Error) => e.message);
    expect(await order([])).toMatch(/Please choose: Crust/);
    const done = await order([option["Cheese burst"]]);
    const saved = await prisma.order.findFirstOrThrow({ where: { storeId: a, source: "MANUAL" }, include: { items: true } });
    expect(done, String(done)).toContain(saved.id);
    expect(saved.items[0]).toMatchObject({ priceInPaiseSnapshot: 74800, variantLabelSnapshot: "Large, Cheese burst", note: "less salt" });
  });

  it("refuses orders outside hours, area and serving time", async () => {
    await saveOrderingAction(a, { ...OPEN, pincodes: "500033, 500034" });
    await add({ size: "Large" });
    expect((await place({ ...HOME, pincode: "110001" })).error).toMatch(/don't deliver to 110001/);
    expect((await place({ fulfilment: "PICKUP", scheduledFor: "2020-01-01T10:00:00.000Z" })).error).toMatch(/no longer possible/);
    await pauseOrdersAction(a, true);
    expect((await place(HOME)).error).toMatch(/Not taking orders right now/);
    await pauseOrdersAction(a, false);
    await saveOrderingAction(a, { ...OPEN, hours: Array.from({ length: 7 }, () => []) });
    expect((await place(HOME)).error).toMatch(/Closed/);
    await saveOrderingAction(a, { ...OPEN, pickup: false });
    expect((await place({ fulfilment: "PICKUP" })).error).toMatch(/Pickup is not offered/);
    // A dish that is never served today.
    await saveOrderingAction(a, OPEN);
    const tomorrow = ((new Date(Date.now() + 5.5 * 3_600_000).getUTCDay() + 6) % 7) + 1;
    await prisma.product.update({ where: { id: pizza }, data: { servingTimes: { days: [(tomorrow + 2) % 7 + 1], from: "08:00", to: "09:00" } } });
    expect((await place(HOME)).error).toMatch(/served 8 am to 9 am/);
    await prisma.product.update({ where: { id: pizza }, data: { servingTimes: { days: [1, 2, 3, 4, 5, 6, 7], from: "00:00", to: "23:59" } } });
    // A shop that sends parcels has no pickup, even when a form asks for it.
    session.id = fx.storeB.ownerId;
    expect((await saveOrderingAction(fx.storeB.id, OPEN)).error).toMatch(/shoppers need your address/);
  });

  it("sold out for today comes back by itself", async () => {
    await setDishSoldOutAction(a, pizza, true);
    expect((await add({ size: "Large" })).error).toBe("This is sold out for today.");
    expect((await findProductCards(a, "x", { where: { id: pizza }, take: 1 }))[0].inStock).toBe(false);
    expect((await loadProductPage(a, "garden-pizza", 5))!.purchase.variants.some((v) => v.canBuy)).toBe(false);
    const { soldOutUntil } = await prisma.product.findUniqueOrThrow({ where: { id: pizza } });
    expect(soldOutUntil!.getTime() - Date.now()).toBeLessThanOrEqual(24 * 3_600_000);
    await prisma.product.update({ where: { id: pizza }, data: { soldOutUntil: new Date(Date.now() - 1000) } });
    expect((await add({ size: "Large" })).error).toBeNull();
  });

  it("a launch is seen, not sold, and tells everybody who asked exactly once", async () => {
    const deck = await prisma.product.create({ data: { storeId: a, name: "Deck", slug: "deck", description: "d", priceInPaise: 100000, inventory: 4, launchAt: new Date(Date.now() + 3_600_000) } });
    expect((await add({ product: deck.id, options: [] })).error).toBe("This item is not on sale yet.");
    expect((await findProductCards(a, "x", { where: { id: deck.id }, take: 1 }))[0].launchAt).toBe(deck.launchAt!.toISOString());
    expect([await notifyMeAction("x", deck.id, "Fan@Example.com"), await notifyMeAction("x", deck.id, "fan@example.com")]).toEqual([{ error: null }, { error: null }]);
    expect(await prisma.productAlert.count({ where: { productId: deck.id } })).toBe(1);
    visitStore(fx.storeB.subdomain);
    expect((await notifyMeAction("x", deck.id, "fan@example.com")).error).toMatch(/no longer available/);
    await queueAvailableEmails();
    const mails = () => prisma.notificationLog.findMany({ where: { storeId: a, eventType: "PRODUCT_AVAILABLE" } });
    expect(await mails()).toEqual([]);
    await prisma.product.update({ where: { id: deck.id }, data: { launchAt: new Date(Date.now() - 1000) } });
    await Promise.all([queueAvailableEmails(), queueAvailableEmails()]);
    await queueAvailableEmails();
    const sent = await mails();
    expect(sent.map((m) => m.recipient)).toEqual(["fan@example.com"]);
    const mail = await renderStoreEmail(sent[0]);
    expect("skip" in mail ? mail.skip : [mail.subject, mail.html.includes("/products/deck")]).toEqual(["Deck is here", true]);
    visitStore(fx.storeA.subdomain);
    expect((await add({ product: deck.id, options: [] })).error).toBeNull();
  });

  it("fields belong to categories: a laptop is not asked for a phone's camera", async () => {
    const [phones, laptops] = await Promise.all(["Phones", "Laptops"].map((name) => prisma.category.create({ data: { storeId: a, name, slug: name.toLowerCase() } })));
    expect((await addSpecSetAction(a, { set: "phone", categoryId: phones.id })).added).toBeGreaterThan(5);
    expect((await addSpecSetAction(a, { set: "laptop", categoryId: laptops.id })).error).toBeNull();
    expect((await addSpecSetAction(a, { set: "phone", categoryId: "other-store" })).error).toBeTruthy();
    const fields = await prisma.customFieldDefinition.findMany({ where: { storeId: a } });
    expect(fields.find((d) => d.key === "ram")!.categoryIds).toEqual([phones.id, laptops.id]);
    expect(fields.find((d) => d.key === "ports")!.categoryIds).toEqual([laptops.id]);
    const create = (name: string, categoryId: string, specs: Record<string, string>) =>
      createProductAction(a, { error: null }, form({ name, description: "d", priceRupees: "50000", categoryId, status: "ACTIVE", inventory: "3", ...Object.fromEntries(Object.entries(specs).map(([k, v]) => [`customField_${k}`, v])) })).catch((e: Error) => ({ error: e.message.startsWith("NEXT_REDIRECT") ? null : e.message }));
    expect((await create("Phone One", phones.id, { ram: "8 GB", rear_camera: "50 MP", ports: "HDMI" })).error).toBeNull();
    expect((await create("Laptop One", laptops.id, { ram: "16 GB", rear_camera: "50 MP", ports: "HDMI" })).error).toBeNull();
    expect((await create("Laptop Two", laptops.id, { ram: "9 GB" })).error).toMatch(/Memory/);
    const saved = await prisma.product.findMany({ where: { storeId: a, name: { endsWith: "One" } }, orderBy: { name: "asc" } });
    expect(saved.map((p) => p.customFields)).toEqual([expect.not.objectContaining({ rear_camera: "50 MP" }), expect.not.objectContaining({ ports: "HDMI" })]);
    // Lists become filters, important fields go onto the card.
    const listing = await getListing({ storeId: a, subdomainParam: "x", base: { kind: "all" }, filters: parseListingParams({ cf_ram: "16 gb" }), pageSize: 12, defaultSort: "newest" });
    expect(listing.products.map((p) => [p.name, p.highlights])).toEqual([["Laptop One", [{ label: "Memory", value: "16 GB" }]]]);
  });
});
