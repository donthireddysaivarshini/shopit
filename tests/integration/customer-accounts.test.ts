import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { cookieJar, visitStore } from "../lib/request-context";
import { createTwoStoreFixture, type TwoStoreFixture } from "../fixtures/two-stores";

/** Phase 7: AU-CUS-02 to 09, AC-CUS-01, 02, 04 and AC-CART-03, through the actions the pages use. */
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
vi.mock("@/lib/queues", async (original) => ({ ...(await original<typeof import("@/lib/queues")>()), getQueue: () => null }));

import { GET as exportData } from "@/app/storefront/[subdomain]/account/export/route";
import OrderPage from "@/app/storefront/[subdomain]/account/(area)/orders/[orderNumber]/page";
import {
  changeShopperPasswordAction, confirmShopperCodeAction, deleteShopperAccountAction, getShopperFlowAction, loginShopperAction, logoutShopperEverywhereAction, registerShopperAction,
  requestAccountDeletionAction, requestShopperEmailCodeAction, requestShopperPasswordResetAction, resendShopperCodeAction, resetShopperPasswordAction,
} from "@/lib/actions/shopper-auth-actions";
import { deleteShopperAddressAction, saveShopperAddressAction, setDefaultShopperAddressAction, updateShopperProfileAction } from "@/lib/actions/shopper-actions";
import { findOrCreateCustomerTx } from "@/lib/customers/identity";
import { clearCapturedEmails, getCapturedEmails } from "@/lib/email/provider";
import { canAccessOrder } from "@/lib/order-access";
import { resetMemoryRateLimitsForTests } from "@/lib/rate-limit";
import { getAuthenticatedShopper, getShopperCookieName } from "@/lib/shopper-auth";

const form = (entries: Record<string, string>) => {
  const fd = new FormData();
  Object.entries(entries).forEach(([k, v]) => fd.set(k, v));
  return fd;
};
/** The address an action sends the browser to, or the error it shows. */
const outcome = (p: Promise<{ error: string | null } | void>) =>
  p.then((r) => `error: ${r?.error}`, (e: Error) => (e.message.startsWith("NEXT_REDIRECT:") ? e.message.slice(14) : Promise.reject(e)));
const none = { error: null };

describe("Customer accounts of a store", () => {
  const run = Date.now();
  const mail = (name: string) => `${name}-${run}@shopper.test`;
  const PASSWORD = "Indigo-Vat-7";
  let fx: TwoStoreFixture;
  let n = 0;

  const codeFor = (to: string) => getCapturedEmails().filter((m) => m.to === to).at(-1)?.text.match(/\b\d{6}\b/)?.[0] ?? "";
  const other = (code: string) => (code === "123456" ? "654321" : "123456");
  const askRegister = (email: string, extra: Record<string, string> = {}) => outcome(registerShopperAction("x", none, form({ email, password: PASSWORD, firstName: "Asha", lastName: "Rao", ...extra })));
  const confirm = (code: string) => outcome(confirmShopperCodeAction("x", none, form({ code })));
  const login = (email: string, password = PASSWORD, extra = {}) => outcome(loginShopperAction("x", none, form({ email, password, ...extra })));
  const register = async (email: string, extra: Record<string, string> = {}) => {
    expect(await askRegister(email, extra)).toBe("/account/verify");
    expect(await confirm(codeFor(email))).toBe(extra.returnTo ?? "/account");
    return prisma.customer.findUniqueOrThrow({ where: { storeId_emailNormalized: { storeId: fx.storeA.id, emailNormalized: email } } });
  };
  const guestOrder = (storeId: string, email: string, customerId: string | null = null) =>
    prisma.order.create({
      data: { storeId, customerId, orderNumber: `CA-${run}-${++n}`, customerName: "Asha Rao", customerEmail: email, customerPhone: "+919800000001", shippingAddress: { addressLine: "1 Street", city: "Pune", pincode: "411001" }, subtotalInPaise: 100, totalInPaise: 100 },
    });
  const me = (storeId = fx.storeA.id) => getAuthenticatedShopper(storeId);

  beforeAll(async () => {
    fx = await createTwoStoreFixture("cust");
  });
  beforeEach(() => {
    cookieJar.clear();
    clearCapturedEmails();
    resetMemoryRateLimitsForTests();
    visitStore(fx.storeA.subdomain);
  });
  afterAll(async () => {
    const storeId = { in: [fx.storeA.id, fx.storeB.id] };
    await prisma.otpChallenge.deleteMany({ where: { storeId } });
    await prisma.order.deleteMany({ where: { storeId } });
    await fx.cleanup();
  });

  it("opens an account only after the email was confirmed, and then goes back to where the shopper was", async () => {
    const email = mail("new");
    expect(await askRegister(email, { returnTo: "/checkout", acceptsMarketing: "on" })).toBe("/account/verify");
    expect(await prisma.customer.count({ where: { emailNormalized: email } })).toBe(0);
    expect(await me()).toBeNull();
    const [message] = getCapturedEmails();
    expect(message.fromName).toMatch(/^Fixture Store A/);
    expect(await confirm(codeFor(email))).toBe("/checkout");
    const customer = (await me())!;
    expect(customer).toMatchObject({ email, firstName: "Asha", name: "Asha Rao", hasAccount: true, acceptsMarketing: true, storeId: fx.storeA.id });
    expect(customer.emailVerifiedAt && customer.marketingConsentAt).toBeTruthy();
    expect(await askRegister("nonsense")).toMatch(/valid email/);
    expect(await askRegister(mail("short"), { password: "1234567" })).toMatch(/at least 8/);
  });

  it("two stores, one email: separate accounts, passwords and cookies", async () => {
    const email = mail("both");
    await register(email);
    const cookieOfA = cookieJar.get(getShopperCookieName(fx.storeA.id))!;
    cookieJar.clear();
    visitStore(fx.storeB.subdomain);
    expect(await login(email)).toMatch(/not correct/);
    expect(await askRegister(email, { password: "Other-Secret-9" })).toBe("/account/verify");
    await confirm(codeFor(email));
    expect((await me(fx.storeB.id))?.storeId).toBe(fx.storeB.id);
    cookieJar.clear();
    expect(await login(email)).toMatch(/not correct/);
    // The cookie of store A under the name store B expects.
    cookieJar.set(getShopperCookieName(fx.storeB.id), cookieOfA);
    expect(await me(fx.storeB.id)).toBeNull();
    // A code asked for in one store does not work in the other.
    cookieJar.clear();
    visitStore(fx.storeA.subdomain);
    await outcome(requestShopperEmailCodeAction("x", none, form({ email })));
    visitStore(fx.storeB.subdomain);
    expect(await getShopperFlowAction("x")).toBeNull();
    expect(await confirm(codeFor(email))).toMatch(/Start again/);
  });

  it("never says whether an email is known", async () => {
    const known = mail("known");
    await register(known);
    cookieJar.clear();
    clearCapturedEmails();
    const unknown = mail("unknown");
    expect(await askRegister(known, { password: "Attacker-Pass-1" })).toBe(await askRegister(unknown));
    expect(codeFor(known)).toBe(""); // the owner is told about the account, without a code
    expect(getCapturedEmails().filter((m) => m.to === known)).toHaveLength(1);
    const ask = (email: string) => outcome(requestShopperPasswordResetAction("x", none, form({ email })));
    clearCapturedEmails();
    expect(await ask(known)).toBe(await ask(unknown));
    expect(getCapturedEmails().map((m) => m.to)).toEqual([known]);
    expect(await login(known, "wrong-password")).toBe(await login(unknown, "wrong-password"));
    // The refused registration did not change the password.
    expect(await login(known)).toBe("/account");
  });

  it("a code works once, for five tries and ten minutes", async () => {
    const email = mail("code");
    await askRegister(email);
    const flow = new Map(cookieJar);
    const code = codeFor(email);
    for (let i = 0; i < 5; i++) expect(await confirm(other(code))).toMatch(/not correct/);
    expect(await confirm(code)).toMatch(/not correct/);

    expect((await resendShopperCodeAction("x")).error).toBeNull();
    const second = codeFor(email);
    await prisma.otpChallenge.updateMany({ where: { target: email, consumedAt: null }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await confirm(second)).toMatch(/not correct/);

    await resendShopperCodeAction("x");
    const third = codeFor(email);
    const saved = new Map(cookieJar);
    expect(await confirm(third)).toBe("/account");
    cookieJar.clear();
    for (const [k, v] of saved.size ? saved : flow) cookieJar.set(k, v);
    expect(await confirm(third)).toMatch(/not correct/);
  });

  it("wrong tries at the same moment cannot exceed the limit", async () => {
    const email = mail("race");
    await askRegister(email);
    const code = codeFor(email);
    await Promise.all(Array.from({ length: 12 }, () => confirm(other(code))));
    expect((await prisma.otpChallenge.findFirstOrThrow({ where: { target: email } })).attempts).toBe(5);
    expect(await confirm(code)).toMatch(/not correct/);
  });

  it("shows guest orders only after the same email was confirmed", async () => {
    const email = mail("guest");
    const [linked, loose, foreign] = [
      await prisma.$transaction((tx) => findOrCreateCustomerTx(tx, { storeId: fx.storeA.id, email: email.toUpperCase(), phone: null, name: "Asha Rao" })).then((c) => guestOrder(fx.storeA.id, email, c.id)),
      await guestOrder(fx.storeA.id, ` ${email.toUpperCase()}`),
      await guestOrder(fx.storeB.id, email),
    ];
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: linked.customerId! } })).hasAccount).toBe(false);
    // Somebody else, signed in, sees neither.
    await register(mail("stranger"));
    expect(await canAccessOrder(linked)).toBe(false);
    const open = (orderNumber: string) => OrderPage({ params: Promise.resolve({ subdomain: fx.storeA.subdomain, orderNumber }) });
    await expect(open(linked.orderNumber)).rejects.toThrow("NEXT_NOT_FOUND");
    cookieJar.clear();
    await expect(open(linked.orderNumber)).rejects.toThrow(/\/account\/login\?returnTo=/);

    const customer = await register(email);
    expect(customer.id).toBe(linked.customerId);
    const mine = await prisma.order.findMany({ where: { customerId: customer.id }, select: { id: true } });
    expect(mine.map((o) => o.id).sort()).toEqual([linked.id, loose.id].sort());
    await expect(open(linked.orderNumber)).resolves.toBeTruthy();
    await expect(open(foreign.orderNumber)).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("two first orders at the same moment make one customer", async () => {
    const input = { storeId: fx.storeA.id, email: mail("twice"), phone: `+9197${String(run).slice(-8)}`, name: "Asha Rao" };
    const both = await Promise.all([1, 2, 3].map(() => prisma.$transaction((tx) => findOrCreateCustomerTx(tx, input))));
    expect(new Set(both.map((c) => c.id)).size).toBe(1);
    // A family member with the same phone gets a record without it.
    const relative = await prisma.$transaction((tx) => findOrCreateCustomerTx(tx, { ...input, email: mail("relative") }));
    expect(relative.phone).toBeNull();
  });

  it("a new password ends every other session", async () => {
    const email = mail("reset");
    await register(email);
    const phone = new Map(cookieJar);
    cookieJar.clear();
    expect(await outcome(requestShopperPasswordResetAction("x", none, form({ email })))).toBe("/account/reset-password");
    const code = codeFor(email);
    const reset = (password: string) => outcome(resetShopperPasswordAction("x", none, form({ code, password })));
    expect(await reset("short")).toMatch(/at least 8/);
    expect(await reset("New-Secret-22")).toBe("/account");
    expect((await me())?.email).toBe(email);
    const laptop = new Map(cookieJar);
    const use = (jar: Map<string, string>) => (cookieJar.clear(), jar.forEach((v, k) => cookieJar.set(k, v)));
    use(phone);
    expect(await me()).toBeNull();
    expect(await login(email)).toMatch(/not correct/);

    use(laptop);
    const change = (currentPassword: string) => changeShopperPasswordAction("x", none, form({ currentPassword, newPassword: "Third-Secret-33" }));
    expect((await change("wrong")).error).toMatch(/current password/);
    expect((await change("New-Secret-22")).error).toBeNull();
    expect(await me()).not.toBeNull();
    const now = new Map(cookieJar);
    use(laptop);
    expect(await me()).toBeNull();
    use(now);
    await outcome(logoutShopperEverywhereAction("x"));
    use(now);
    expect(await me()).toBeNull();
    expect(getCapturedEmails().filter((m) => m.to === email && /password/i.test(m.subject)).length).toBeGreaterThanOrEqual(2);
  });

  it("locks an account after five wrong passwords and tells its owner", async () => {
    const email = mail("lock");
    const customer = await register(email);
    cookieJar.clear();
    clearCapturedEmails();
    for (let i = 0; i < 5; i++) await login(email, "wrong-password");
    expect(await login(email)).toMatch(/not correct/);
    expect(getCapturedEmails().filter((m) => m.to === email)).toHaveLength(1);
    await prisma.customer.update({ where: { id: customer.id }, data: { lockedUntil: new Date(Date.now() - 1) } });
    expect(await login(email, PASSWORD, { returnTo: "https://evil.test" })).toBe("/account");
    // A blocked customer is out at once.
    await prisma.customer.update({ where: { id: customer.id }, data: { status: "BLOCKED" } });
    expect(await me()).toBeNull();
    expect(await login(email)).toMatch(/not correct/);
  });

  it("the bag of the visitor joins the bag of the account, within the stock", async () => {
    const email = mail("bag");
    const customer = await register(email);
    const product = (name: string, storeId: string, inventory: number) => prisma.product.create({ data: { storeId, name, slug: `${name}-${run}`, description: "d", priceInPaise: 100, inventory } });
    const [few, plenty, foreign] = [await product("few", fx.storeA.id, 4), await product("plenty", fx.storeA.id, 50), await product("foreign", fx.storeB.id, 5)];
    const cart = await prisma.cart.create({ data: { storeId: fx.storeA.id, customerId: customer.id } });
    await prisma.cartItem.create({ data: { cartId: cart.id, lineKey: `${few.id}:base`, productId: few.id, quantity: 3 } });
    cookieJar.clear();
    cookieJar.set(`shopit_cart_${fx.storeA.id}`, JSON.stringify([{ productId: few.id, quantity: 3 }, { productId: plenty.id, quantity: 2 }, { productId: foreign.id, quantity: 1 }]));
    cookieJar.set(`shopit_wishlist_${fx.storeA.id}`, JSON.stringify([plenty.id, foreign.id]));
    expect(await login(email)).toBe("/account");
    const items = await prisma.cartItem.findMany({ where: { cartId: cart.id }, select: { productId: true, quantity: true } });
    expect(Object.fromEntries(items.map((i) => [i.productId, i.quantity]))).toEqual({ [few.id]: 4, [plenty.id]: 2 });
    expect((await prisma.wishlistItem.findMany({ where: { customerId: customer.id } })).map((w) => w.productId)).toEqual([plenty.id]);
  });

  it("keeps exactly one first address, and no address of another customer can be touched", async () => {
    const address = (label: string, extra = {}) => form({ label, recipientName: "Asha", phone: "98765 43210", addressLine: "10 Church Street", city: "Bengaluru", state: "Karnataka", pincode: "560001", ...extra });
    const victim = await register(mail("victim"));
    expect((await saveShopperAddressAction("x", null, none, address("Home"))).error).toBeNull();
    const [theirs] = await prisma.customerAddress.findMany({ where: { customerId: victim.id } });
    cookieJar.clear();
    const customer = await register(mail("addr"));
    const all = () => prisma.customerAddress.findMany({ where: { customerId: customer.id }, orderBy: { createdAt: "asc" } });

    expect((await saveShopperAddressAction("x", null, none, address("Home", { pincode: "012345" }))).error).toMatch(/pincode/);
    expect((await saveShopperAddressAction("x", null, none, address("Home", { state: "Atlantis" }))).error).toMatch(/state/i);
    await Promise.all(["A", "B", "C"].map((l) => saveShopperAddressAction("x", null, none, address(l, l === "C" ? { isDefault: "on" } : {}))));
    expect((await all()).filter((a) => a.isDefault)).toHaveLength(1);
    expect((await all())[0]).toMatchObject({ phone: "+919876543210", stateCode: "29" });
    const spare = (await all()).find((a) => !a.isDefault)!;
    await setDefaultShopperAddressAction("x", spare.id);
    expect((await all()).filter((a) => a.isDefault).map((a) => a.id)).toEqual([spare.id]);
    await deleteShopperAddressAction("x", spare.id);
    expect((await all()).filter((a) => a.isDefault)).toHaveLength(1);
    for (let i = 0; i < 9; i++) await saveShopperAddressAction("x", null, none, address(`N${i}`));
    expect(await all()).toHaveLength(10);

    expect((await saveShopperAddressAction("x", theirs.id, none, address("Mine"))).error).toMatch(/no longer exists/);
    await setDefaultShopperAddressAction("x", theirs.id);
    await deleteShopperAddressAction("x", theirs.id);
    expect(await prisma.customerAddress.findUnique({ where: { id: theirs.id } })).toMatchObject({ label: "Home", isDefault: true });
  });

  it("saves the profile, and consent only when it is given", async () => {
    const customer = await register(mail("profile"));
    const save = (extra: Record<string, string>) => updateShopperProfileAction("x", none, form({ firstName: "Devi", lastName: "", phone: "", ...extra }));
    expect((await save({ acceptsMarketing: "on", phone: "12" })).error).toMatch(/10-digit/);
    expect((await save({ acceptsMarketing: "on" })).error).toBeNull();
    const row = () => prisma.customer.findUniqueOrThrow({ where: { id: customer.id } });
    expect(await row()).toMatchObject({ name: "Devi", lastName: null, acceptsMarketing: true });
    await save({});
    expect(await row()).toMatchObject({ acceptsMarketing: false, marketingConsentAt: null });
  });

  it("gives out the data of the person, and deletes the person but not the orders", async () => {
    const email = mail("leave");
    const customer = await register(email);
    const order = await guestOrder(fx.storeA.id, email, customer.id);
    await saveShopperAddressAction("x", null, none, form({ recipientName: "Asha", phone: "9876543210", addressLine: "10 Church Street", city: "Bengaluru", state: "Karnataka", pincode: "560001" }));
    const get = () => exportData(new Request("http://x"), { params: Promise.resolve({ subdomain: fx.storeA.subdomain }) });
    const file = await (await get()).text();
    for (const part of [email, order.orderNumber, "10 Church Street"]) expect(file).toContain(part);
    expect(file).not.toMatch(/passwordHash|\$2[aby]\$|notes|sessionVersion/);

    expect((await requestAccountDeletionAction("x")).error).toBeNull();
    const code = codeFor(email);
    expect(await outcome(deleteShopperAccountAction("x", none, form({ code: other(code) })))).toMatch(/not correct/);
    expect(await outcome(deleteShopperAccountAction("x", none, form({ code })))).toBe("/");
    expect(await me()).toBeNull();
    expect((await get()).status).toBe(401);
    expect(await prisma.customer.findUniqueOrThrow({ where: { id: customer.id } })).toMatchObject({ email: null, emailNormalized: null, phone: null, passwordHash: null, firstName: null, hasAccount: false });
    expect(await prisma.customerAddress.count({ where: { customerId: customer.id } })).toBe(0);
    expect(await prisma.order.count({ where: { id: order.id } })).toBe(1);
    // The address is free again: a new account starts empty except for the confirmed orders rule.
    cookieJar.clear();
    resetMemoryRateLimitsForTests();
    expect((await register(email)).id).not.toBe(customer.id);
  });
});
