import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { cookieJar, useBrowser, visitStore } from "../lib/request-context";
import { createTwoStoreFixture, type TwoStoreFixture } from "../fixtures/two-stores";

/** Phase 13: AC-ANA-01, AC-ANA-02, AC-SET-02, AC-DISC-03 and the customer pages, with the real queries and actions. */
const session = vi.hoisted(() => ({ id: "" }));
vi.mock("next/headers", async () => (await import("../lib/request-context")).nextHeadersMock);
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), unstable_cache: (load: unknown) => load }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(`REDIRECT:${url}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/auth", () => ({ auth: async () => (session.id ? { user: session } : null) }));

import { GET as exportCustomers } from "@/app/api/stores/[storeId]/customers/export/route";
import { GET as exportReport } from "@/app/api/stores/[storeId]/reports/[report]/route";
import { POST as visit } from "@/app/api/storefront/[subdomain]/events/route";
import { addToCartAction } from "@/lib/actions/cart-actions";
import { anonymiseCustomerAction, updateCustomerAction } from "@/lib/actions/customer-actions";
import { deleteDiscountAction } from "@/lib/actions/discount-actions";
import { searchDashboardAction } from "@/lib/actions/search-actions";
import { loadAttention } from "@/lib/attention";
import { countCustomers, listCustomers, readCustomerFilter } from "@/lib/customers/crm";
import { before, eachDay, lastDays, readPeriod } from "@/lib/reports/period";
import { buyerCounts, cityReport, discountReport, funnelReport, orderCounts, productReport, salesReport } from "@/lib/reports/reports";

const MARCH = { from: "2026-03-01", to: "2026-03-31", days: 31 };
const EMPTY = readCustomerFilter({});
const ALL = { skip: 0, take: 100 };

describe("Reports and customers", () => {
  let fx: TwoStoreFixture;
  let a: string;
  let n = 0;
  const who = { asha: "", ravi: "", staff: "" };

  type Over = { at: string; total?: number; method?: string; paid?: string; status?: "CONFIRMED" | "CANCELLED" | "FAILED" | "DELIVERED" | "PENDING_PAYMENT"; customer?: string; code?: string; discount?: number; city?: string; storeId?: string; units?: number };
  async function order(o: Over) {
    n += 1;
    const { total = 100000, discount = 0, units = 1 } = o;
    return prisma.order.create({
      data: {
        storeId: o.storeId ?? a, customerId: o.customer, orderNumber: `RP-${n}-${Date.now()}`, status: o.status ?? "CONFIRMED", paymentMethod: o.method ?? "RAZORPAY", paymentStatus: o.paid ?? "PAID", placedAt: new Date(o.at), customerName: "C", customerEmail: "c@rep.test", customerPhone: "+919800000009",
        shippingAddress: { city: o.city ?? "Pune" }, subtotalInPaise: total + discount - 5000, discountInPaise: discount, discountCode: o.code, shippingInPaise: 5000, taxInPaise: 1000, totalInPaise: total,
        items: { create: { productNameSnapshot: "Saree", variantLabelSnapshot: "Red", priceInPaiseSnapshot: Math.round((total + discount - 5000) / units), quantity: units, discountInPaise: discount } },
        payments: { create: { storeId: o.storeId ?? a, purpose: "STOREFRONT_ORDER", provider: o.method ?? "RAZORPAY", status: "SUCCESS", amountInPaise: total, merchantTransactionId: `rp_${n}_${Date.now()}` } },
      },
      include: { payments: true },
    });
  }
  const refund = (o: Awaited<ReturnType<typeof order>>, amount: number, at: string, status = "PROCESSED") =>
    prisma.refund.create({ data: { storeId: o.storeId, orderId: o.id, paymentId: o.payments[0].id, amountInPaise: amount, status, provider: "RAZORPAY", processedAt: status === "PROCESSED" ? new Date(at) : null, idempotencyKey: `rf_${o.id}_${amount}` } });
  const csv = async (res: Response) => (await res.text()).trim().split("\n");

  beforeAll(async () => {
    fx = await createTwoStoreFixture("rep");
    a = fx.storeA.id;
    const person = async (email: string, more = {}) => (await prisma.customer.create({ data: { storeId: a, email, emailNormalized: email, name: "Asha Rao", ...more } })).id;
    who.asha = await person("asha@rep.test", { hasAccount: true, acceptsMarketing: true, tags: ["Wholesale"], phone: "+919800000001" });
    who.ravi = await person("ravi@rep.test", { name: "=Ravi" });
    who.staff = (await prisma.user.create({ data: { email: `staff_${Date.now()}@rep.test`, passwordHash: "x" } })).id;
    await prisma.storeMember.create({ data: { storeId: a, userId: who.staff, role: "ORDER_STAFF" } });
  });
  beforeEach(() => {
    session.id = fx.storeA.ownerId;
    cookieJar.clear();
    visitStore(fx.storeA.subdomain);
  });
  afterAll(async () => {
    await prisma.order.deleteMany({ where: { storeId: { in: [a, fx.storeB.id] } } });
    await fx.cleanup();
    await prisma.user.deleteMany({ where: { id: who.staff } });
  });

  it("sales are money received minus refunds, by days in India (AC-ANA-01)", async () => {
    // 28 February 23:30 and 1 March 00:30 in India; both are 28 February in UTC.
    await order({ at: "2026-02-28T18:00:00Z", customer: who.asha });
    const first = await order({ at: "2026-02-28T19:00:00Z", customer: who.asha, code: "TEN", discount: 10000, units: 2 });
    await order({ at: "2026-03-05T06:00:00Z", method: "COD", paid: "COD_COLLECTED", status: "DELIVERED", total: 60000, customer: who.ravi, city: " mumbai " });
    // Not money: cash still to come, a payment that never arrived, and another store.
    await order({ at: "2026-03-06T06:00:00Z", method: "COD", paid: "COD_PENDING", total: 70000, customer: who.ravi });
    await order({ at: "2026-03-06T06:00:00Z", paid: "FAILED", status: "FAILED" });
    await order({ at: "2026-03-06T06:00:00Z", storeId: fx.storeB.id, total: 999900 });
    const cancelled = await order({ at: "2026-03-07T06:00:00Z", paid: "REFUNDED", status: "CANCELLED", total: 50000 });
    await refund(cancelled, 50000, "2026-03-08T06:00:00Z");
    await refund(first, 20000, "2026-04-02T06:00:00Z"); // the money left in April
    await refund(first, 1000, "", "FAILED");

    const march = await salesReport(a, MARCH);
    expect(march.sum).toEqual({ orders: 3, items: 95000 + 10000 + 55000 + 45000, discounts: 10000, delivery: 15000, tax: 3000, total: 210000, refunds: 50000, net: 160000 });
    expect(march.average).toBe(70000);
    expect(march.days).toHaveLength(31);
    expect(march.days[0]).toMatchObject({ day: "2026-03-01", orders: 1, total: 100000 });
    expect(march.days[7]).toMatchObject({ day: "2026-03-08", orders: 0, refunds: 50000, net: -50000 });
    expect((await salesReport(a, before(MARCH))).sum.net).toBe(100000);
    expect((await salesReport(a, { from: "2026-04-01", to: "2026-04-30", days: 30 })).sum.net).toBe(-20000);

    expect(await orderCounts(a, MARCH)).toEqual({ placed: 4, prepaid: 2, cod: 2, cancelled: 1, returnedToSeller: 0, toCollect: 70000 });
    expect(await productReport(a, MARCH, 5)).toMatchObject([{ name: "Saree", variant: "Red", units: 4 }]);
    expect(await discountReport(a, MARCH, 5)).toEqual([{ code: "TEN", uses: 1, given: 10000, revenue: 100000 }]);
    expect((await cityReport(a, MARCH, 5)).map((c) => [c.city, c.orders])).toEqual([["Pune", 2], ["Mumbai", 1]]);
    expect(await buyerCounts(a, MARCH)).toEqual({ buyers: 2, returning: 1 });

    const lines = await csv(await exportReport(new Request("http://x.test/?from=2026-03-01&to=2026-03-31"), { params: Promise.resolve({ storeId: a, report: "sales" }) }));
    // The plan of the store decides how far back a file goes.
    expect(lines[0]).toContain("Net (INR)");
    session.id = who.staff;
    await expect(exportReport(new Request("http://x.test/"), { params: Promise.resolve({ storeId: a, report: "sales" }) })).rejects.toThrow();
  });

  it("the period: India days, limits of the plan, nonsense falls back", () => {
    const now = new Date("2026-03-10T20:00:00Z"); // 11 March in India
    expect(lastDays(1, now)).toEqual({ from: "2026-03-11", to: "2026-03-11", days: 1 });
    expect(eachDay(lastDays(3, now))).toEqual(["2026-03-09", "2026-03-10", "2026-03-11"]);
    expect(readPeriod({}, 365, now)).toEqual({ from: "2026-02-10", to: "2026-03-11", days: 30, shortened: false });
    expect(readPeriod({ from: "2025-01-01", to: "2026-03-05" }, 30, now)).toMatchObject({ from: "2026-02-10", to: "2026-03-05", shortened: true });
    expect(readPeriod({ from: "2026-03-09", to: "2026-03-01" }, 365, now).days).toBe(30);
    expect(readPeriod({ from: "x", to: "2099-01-01" }, 365, now)).toMatchObject({ to: "2026-03-11" });
  });

  it("the funnel comes from recorded visits, and says so when there are none (AC-ANA-02)", async () => {
    const today = lastDays(1);
    expect(await funnelReport(a, today)).toBeNull();
    const product = await prisma.product.create({ data: { storeId: a, name: "Stole", slug: "stole", description: "d", priceInPaise: 90000, inventory: 5 } });
    const open = (path: string, headers: Record<string, string> = {}, sub = fx.storeA.subdomain) => visit(new Request("http://x.test/api/events", { method: "POST", headers, body: JSON.stringify({ path }) }), { params: Promise.resolve({ subdomain: sub }) });
    expect((await open("/")).status).toBe(204);
    await open("/products/stole");
    const fd = new FormData();
    fd.set("quantity", "1");
    expect((await addToCartAction(fx.storeA.subdomain, product.id, fd)).error).toBeNull();
    await open("/checkout");
    useBrowser("somebody else, who only looks");
    await open("/");
    await open("/products/does-not-exist");
    await open("/", { "user-agent": "Googlebot/2.1" });
    expect((await open("nonsense")).status).toBe(400);
    expect((await open("/", {}, "no-such-store")).status).toBe(404);
    expect(await funnelReport(a, today)).toEqual({ visits: 2, product: 1, bag: 1, checkout: 1, purchase: 0 });
    const events = await prisma.analyticsEvent.findMany({ where: { storeId: a } });
    expect(events).toHaveLength(6);
    expect(cookieJar.has("shop_visit")).toBe(false);
    expect(events.filter((e) => e.productId).every((e) => e.productId === product.id)).toBe(true);
    expect(await funnelReport(fx.storeB.id, today)).toBeNull();
  });

  it("customers: spent matches the sales, nothing is cut off, filters and export agree (AC-SET-02)", async () => {
    const rows = await listCustomers(a, EMPTY, ALL);
    expect(rows.map((r) => [r.email, r.orders, r.spentInPaise])).toEqual([["ravi@rep.test", 2, 60000], ["asha@rep.test", 2, 180000]]);
    expect((await listCustomers(a, { ...EMPTY, sort: "spent" }, ALL)).map((r) => r.id)).toEqual([who.asha, who.ravi]);
    const only = async (f: object) => (await listCustomers(a, { ...EMPTY, ...f }, ALL)).map((r) => r.id);
    expect(await only({ kind: "guest" })).toEqual([who.ravi]);
    expect(await only({ consent: true })).toEqual([who.asha]);
    expect(await only({ tag: "Wholesale" })).toEqual([who.asha]);
    expect(await only({ q: "RAVI@" })).toEqual([who.ravi]);
    expect(await only({ q: "%" })).toEqual([]);
    expect(await countCustomers(fx.storeB.id, EMPTY)).toBe(0);

    await prisma.customer.createMany({ data: Array.from({ length: 620 }, (_, i) => ({ storeId: a, name: `Many ${i}`, email: `m${i}@rep.test`, emailNormalized: `m${i}@rep.test` })) });
    const lines = await csv(await exportCustomers(new Request("http://x.test/"), { params: Promise.resolve({ storeId: a }) }));
    expect(lines).toHaveLength(1 + 622);
    expect(new Set(lines).size).toBe(623);
    expect(lines.some((l) => l.includes("'=Ravi"))).toBe(true); // no formula for Excel
    expect(await csv(await exportCustomers(new Request("http://x.test/?q=many&kind=guest"), { params: Promise.resolve({ storeId: a }) }))).toHaveLength(621);
    await prisma.customer.deleteMany({ where: { storeId: a, name: { startsWith: "Many" } } });
  });

  it("notes, tags, blocking and removing personal details, each with its permission", async () => {
    const get = () => prisma.customer.findUniqueOrThrow({ where: { id: who.asha } });
    const { sessionVersion } = await get();
    expect((await updateCustomerAction(a, who.asha, { notes: " Likes silk ", tags: ["VIP", "VIP"] })).error).toBeNull();
    expect(await get()).toMatchObject({ notes: "Likes silk", tags: ["VIP"], status: "ACTIVE", sessionVersion });
    await updateCustomerAction(a, who.asha, { status: "BLOCKED" });
    expect(await get()).toMatchObject({ notes: "Likes silk", status: "BLOCKED", sessionVersion: sessionVersion + 1 });
    await updateCustomerAction(a, who.asha, { status: "ACTIVE" });
    expect(JSON.stringify(await prisma.activityLog.findMany({ where: { storeId: a, entityId: who.asha } }))).not.toContain("silk");

    session.id = who.staff;
    expect((await updateCustomerAction(a, who.asha, { notes: "x" })).error).toBeTruthy();
    session.id = fx.storeB.ownerId;
    expect((await updateCustomerAction(fx.storeB.id, who.asha, { notes: "x" })).error).toBe("Customer not found.");
    expect((await anonymiseCustomerAction(fx.storeB.id, who.asha, true)).error).toBe("Customer not found.");

    session.id = fx.storeA.ownerId;
    const product = await prisma.product.findFirstOrThrow({ where: { storeId: a } });
    await prisma.review.create({ data: { storeId: a, productId: product.id, customerId: who.asha, rating: 5, comment: "Lovely stole", authorName: "Asha R.", authorLocation: "Pune", status: "APPROVED" } });
    expect((await anonymiseCustomerAction(a, who.asha, false)).error).toMatch(/confirm/);
    expect((await anonymiseCustomerAction(a, who.asha, true)).error).toMatch(/open order/);
    await prisma.order.updateMany({ where: { customerId: who.asha }, data: { status: "DELIVERED" } });
    expect((await anonymiseCustomerAction(a, who.asha, true)).error).toBeNull();
    expect(await get()).toMatchObject({ name: "Deleted customer", email: null, phone: null, notes: null, tags: [], deletedAt: expect.any(Date) });
    expect(await prisma.order.count({ where: { customerId: who.asha } })).toBe(2);
    expect(await prisma.review.findFirstOrThrow({ where: { customerId: who.asha } })).toMatchObject({ authorName: "Customer", authorLocation: null, comment: "Lovely stole" });
  });

  it("the to-do list and the search show only what a role may open", async () => {
    await prisma.contactSubmission.create({ data: { storeId: a, name: "X", email: "x@rep.test", message: "Hello" } });
    await prisma.product.create({ data: { storeId: a, name: "Rare shawl", slug: "rare-shawl", description: "d", priceInPaise: 1000, inventory: 1, sku: "SHAWL-1" } });
    const ids = async (role: "OWNER" | "ORDER_STAFF" | "CATALOG_STAFF") => (await loadAttention(a, role)).map((x) => x.id);
    expect(await ids("OWNER")).toEqual(expect.arrayContaining(["to-pack", "low-stock", "messages"]));
    expect(await ids("ORDER_STAFF")).not.toContain("messages");
    expect(await ids("CATALOG_STAFF")).toEqual(["low-stock"]);

    expect((await searchDashboardAction(a, "shawl-1")).map((h) => h.label)).toEqual(["Rare shawl"]);
    expect((await searchDashboardAction(a, "ravi")).map((h) => h.href)).toEqual([`/dashboard/stores/${a}/customers/${who.ravi}`]);
    expect(await searchDashboardAction(a, "r")).toEqual([]);
    await expect(searchDashboardAction(fx.storeB.id, "shawl")).rejects.toThrow("NOT_FOUND");
  });

  it("only a discount nobody used can be deleted (AC-DISC-03)", async () => {
    const make = (code: string, usageCount = 0) => prisma.discount.create({ data: { storeId: a, code, type: "PERCENT", value: 10, usageCount } });
    const [fresh, used] = [await make("FRESH"), await make("USED", 1)];
    expect((await deleteDiscountAction(a, used.id)).error).toMatch(/Switch it off/);
    session.id = fx.storeB.ownerId;
    expect((await deleteDiscountAction(fx.storeB.id, fresh.id)).error).toBeTruthy();
    session.id = fx.storeA.ownerId;
    expect((await deleteDiscountAction(a, fresh.id)).error).toBeNull();
    expect((await prisma.discount.findMany({ where: { storeId: a } })).map((d) => d.code)).toEqual(["USED"]);
  });
});
