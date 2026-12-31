import bcrypt from "bcryptjs";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { createTwoStoreFixture, type TwoStoreFixture } from "../fixtures/two-stores";
import { cookieJar } from "../lib/request-context";

/** AC-ADM-01, AC-ADM-02 and QA-76. */
const session = vi.hoisted(() => ({ id: "", email: "", name: "O", sessionVersion: 1 }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), unstable_cache: (load: () => unknown) => load }));
vi.mock("next/headers", async () => (await import("../lib/request-context")).nextHeadersMock);
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(`REDIRECT:${url}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("react", async (real) => ({ ...(await real<object>()), cache: (fn: unknown) => fn }));
vi.mock("@/lib/auth", () => ({ auth: async () => (session.id ? { user: session } : null) }));

import { GET as openSupportView } from "@/app/api/support-view/route";
import { GET as exportCustomers } from "@/app/api/stores/[storeId]/customers/export/route";
import * as admin from "@/lib/actions/admin-actions";
import { createCategoryAction } from "@/lib/actions/category-actions";
import { endSupportViewAction } from "@/lib/actions/support-view-actions";
import { ADMIN_COOKIE, generateTotpCode, readEnrolment } from "@/lib/admin-auth";
import { checkPagePermission } from "@/lib/dal";
import { resetMemoryRateLimitsForTests } from "@/lib/rate-limit";
import { getRedisProducer } from "@/lib/redis";
import { createOrEnsureAdmin } from "../../scripts/create-admin";

const run = Date.now();
const none = { error: null };
const form = (values: Record<string, string>) => {
  const fd = new FormData();
  Object.entries(values).forEach(([k, v]) => fd.set(k, v));
  return fd;
};
const PASSWORD = "a-long-admin-password";

describe("Platform admin", () => {
  let fx: TwoStoreFixture;
  let clock = Date.now();
  const secrets = new Map<string, string>();
  const mail = (who: string) => `${who}-${run}@admin.test`;
  const idOf = async (who: string) => (await prisma.adminUser.findUniqueOrThrow({ where: { email: mail(who) } })).id;
  const record = async (action: string) => prisma.adminAuditLog.findFirst({ where: { action, adminUser: { email: { endsWith: `-${run}@admin.test` } } }, orderBy: { createdAt: "desc" } });
  /** Also where a real Redis keeps the limits. */
  const forgetLimits = async () => {
    resetMemoryRateLimitsForTests();
    const redis = getRedisProducer();
    const keys = (await redis?.keys("*admin-*")) ?? [];
    if (keys.length > 0) await redis!.del(...keys);
  };
  const signIn = (who: string, code = "", password = PASSWORD) => admin.adminLoginAction(none, form({ email: mail(who), password, totpCode: code }));
  /** Every sign-in needs a fresh code, so the clock moves on. */
  const freshCode = (who: string) => {
    clock += 30_000;
    vi.setSystemTime(clock);
    return generateTotpCode(secrets.get(who)!, clock);
  };
  const enter = async (who: string) => {
    cookieJar.clear();
    await forgetLimits();
    await expect(signIn(who, freshCode(who))).rejects.toThrow("REDIRECT:/admin");
  };
  async function join(who: string, role: "SUPER_ADMIN" | "SUPPORT" | "FINANCE") {
    await forgetLimits();
    await createOrEnsureAdmin(prisma, { email: mail(who), password: PASSWORD, role, name: who });
    cookieJar.clear();
    await expect(signIn(who)).rejects.toThrow("REDIRECT:/admin/enrol");
    const { secret } = (await readEnrolment())!;
    secrets.set(who, secret);
    return admin.confirmAdminTotpAction(none, form({ code: freshCode(who) }));
  }

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: clock });
    fx = await createTwoStoreFixture("adm");
  });
  beforeEach(async () => {
    session.id = "";
    await forgetLimits();
  });
  afterAll(async () => {
    vi.useRealTimers();
    await prisma.impersonationSession.deleteMany({ where: { storeId: { in: [fx.storeA.id, fx.storeB.id] } } });
    await prisma.merchantSupportNote.deleteMany({ where: { storeId: fx.storeA.id } });
    await prisma.platformAnnouncement.deleteMany({ where: { title: `News ${run}` } });
    await prisma.planCoupon.deleteMany({ where: { code: `T${run}` } });
    await prisma.adminUser.deleteMany({ where: { email: { endsWith: `-${run}@admin.test` } } });
    await prisma.subscription.deleteMany({ where: { storeId: { in: [fx.storeA.id, fx.storeB.id] } } });
    await fx.cleanup();
  });

  it("nothing opens before an authenticator app is connected, and then never without its code", async () => {
    await createOrEnsureAdmin(prisma, { email: mail("root"), password: PASSWORD, role: "SUPER_ADMIN", name: "root" });
    await expect(signIn("root")).rejects.toThrow("REDIRECT:/admin/enrol");
    expect(cookieJar.has(ADMIN_COOKIE)).toBe(false);
    await expect(admin.sendOwnerResetAction(fx.storeA.id)).rejects.toThrow("REDIRECT:/admin/login");
    expect((await admin.confirmAdminTotpAction(none, form({ code: "000000" }))).error).toMatch(/not right/);
    const joined = await join("root", "SUPER_ADMIN");
    expect(joined.codes).toHaveLength(10);
    const row = await prisma.adminUser.findUniqueOrThrow({ where: { email: mail("root") } });
    expect(JSON.stringify(row)).not.toContain(secrets.get("root")!);
    expect(JSON.stringify(row)).not.toContain(joined.codes![0]);

    cookieJar.clear();
    const same = "Email, password or code is not right.";
    expect(await signIn("root")).toEqual({ error: same });
    expect(await signIn("root", "000000")).toEqual({ error: same });
    expect(await signIn("root", "", "wrong")).toEqual({ error: same });
    expect(await signIn("nobody", "000000")).toEqual({ error: same });
    const failures = await prisma.adminAuditLog.findMany({ where: { action: "ADMIN_LOGIN_FAILED", adminUser: { email: mail("root") } } });
    expect(failures.map((f) => (f.metadata as { why: string }).why).sort()).toEqual(["code", "code", "password"]);

    // A code works once; so does a recovery code.
    await forgetLimits();
    const code = freshCode("root");
    await expect(signIn("root", code)).rejects.toThrow("REDIRECT:/admin");
    expect(await signIn("root", code)).toEqual({ error: same });
    await expect(signIn("root", joined.codes![0].toLowerCase())).rejects.toThrow("REDIRECT:/admin");
    expect(await signIn("root", joined.codes![0])).toEqual({ error: same });
    const entries = await prisma.adminAuditLog.findMany({ where: { action: "ADMIN_LOGIN", adminUser: { email: mail("root") } } });
    expect(entries.map((f) => (f.metadata as { how: string }).how).sort()).toEqual(["app", "recovery code"]);
  });

  it("locks after five tries for one address", async () => {
    for (let i = 0; i < 5; i++) await signIn("root", "", "wrong");
    expect((await signIn("root", freshCode("root"))).error).toMatch(/Too many/);
  });

  it("roles: support cannot give money away, finance cannot touch stores, a removed person is out at once", async () => {
    await join("helper", "SUPPORT");
    expect((await admin.extendStoreTrialAction(fx.storeA.id, none, form({ days: "5" }))).error).toMatch(/role/);
    expect((await admin.savePlanAction("x", none, form({}))).error).toMatch(/role/);
    expect((await admin.addMerchantSupportNoteAction(fx.storeA.id, none, form({ note: "Called" }))).error).toBeNull();
    const helper = cookieJar.get(ADMIN_COOKIE);
    await join("money", "FINANCE");
    expect((await admin.toggleStoreSuspensionAction(fx.storeA.id, true, none, form({ reason: "because" }))).error).toMatch(/role/);
    expect((await admin.savePlanCouponAction(none, form({ code: `t${run}`, percent: "15", limit: "", until: "", isActive: "on" }))).error).toBeNull();
    await enter("root");
    expect((await admin.setAdminUserActiveAction(await idOf("root"), false)).error).toMatch(/yourself/);
    await admin.setAdminUserActiveAction(await idOf("helper"), false);
    cookieJar.set(ADMIN_COOKIE, helper!);
    await expect(admin.addMerchantSupportNoteAction(fx.storeA.id, none, form({ note: "Again" }))).rejects.toThrow("REDIRECT:/admin/login");
  });

  it("suspending: only looking stays possible, and the end brings back what was there before", async () => {
    await enter("root");
    const a = fx.storeA.id;
    expect((await admin.toggleStoreSuspensionAction(a, true, none, form({ reason: "" }))).error).toMatch(/reason/);
    expect((await admin.toggleStoreSuspensionAction(a, true, none, form({ reason: "Fake goods" }))).error).toBeNull();
    session.id = fx.storeA.ownerId;
    expect((await createCategoryAction(a, none, form({ name: "New" }))).error).toMatch(/suspended/);
    expect((await checkPagePermission(a, "ORDERS_READ")).allowed).toBe(true);
    expect((await admin.toggleStoreSuspensionAction(a, false, none, form({ reason: "Cleared" }))).success).toMatch(/open again/);
    expect((await prisma.store.findUniqueOrThrow({ where: { id: a } })).status).toBe("ACTIVE");

    // Never launched: it does not go live by a suspension. Closed by the owner: only the owner reopens.
    const b = fx.storeB.id;
    await prisma.store.update({ where: { id: b }, data: { status: "DRAFT" } });
    await admin.toggleStoreSuspensionAction(b, true, none, form({ reason: "Check" }));
    expect((await admin.toggleStoreSuspensionAction(b, false, none, form({ reason: "Fine" }))).success).toMatch(/stays private/);
    await prisma.store.update({ where: { id: b }, data: { status: "SUSPENDED", deletionRequestedAt: new Date() } });
    expect((await admin.toggleStoreSuspensionAction(b, false, none, form({ reason: "Fine" }))).error).toMatch(/Only the owner/);
    await prisma.store.update({ where: { id: b }, data: { status: "ACTIVE", deletionRequestedAt: null } });
  });

  it("trials and gifts never touch a merchant who pays", async () => {
    const plan = await prisma.plan.findUniqueOrThrow({ where: { key: "pro" } });
    const past = new Date(clock - 86_400_000);
    const sub = await prisma.subscription.create({ data: { storeId: fx.storeA.id, planId: plan.id, status: "EXPIRED", trialEndsAt: past } });
    expect((await admin.extendStoreTrialAction(fx.storeA.id, none, form({ days: "7" }))).error).toBeNull();
    const longer = await prisma.subscription.findUniqueOrThrow({ where: { id: sub.id } });
    expect(longer.status).toBe("TRIALING");
    expect(Math.round((longer.trialEndsAt!.getTime() - clock) / 86_400_000)).toBe(7);
    expect((await admin.giveStorePlanAction(fx.storeA.id, none, form({ planId: plan.id, months: "3", reason: "Partner" }))).error).toBeNull();
    expect(await prisma.subscription.findUniqueOrThrow({ where: { id: sub.id } })).toMatchObject({ status: "ACTIVE", provider: "MANUAL" });
    expect((await admin.extendStoreTrialAction(fx.storeA.id, none, form({ days: "7" }))).error).toMatch(/Only a trial/);
    await prisma.payment.create({ data: { purpose: "SUBSCRIPTION_MANDATE", status: "SUCCESS", provider: "RAZORPAY", amountInPaise: 1, merchantTransactionId: `adm_${run}`, subscriptionId: sub.id, rawResponse: {} } });
    expect((await admin.giveStorePlanAction(fx.storeA.id, none, form({ planId: plan.id, months: "3", reason: "Partner" }))).error).toMatch(/cancel first/);
    await prisma.payment.deleteMany({ where: { subscriptionId: sub.id } });
  });

  it("support view: read-only, for one store, visible to the owner, once per link, and over when it ends", async () => {
    await enter("root");
    const a = fx.storeA.id;
    expect((await admin.startSupportViewAction(a, none, form({ reason: "" }))).error).toMatch(/reason/);
    const url = await admin.startSupportViewAction(a, none, form({ reason: "Ticket 12" })).catch((e: Error) => e.message.replace("REDIRECT:", ""));
    // On the merchant host: another browser session, without the admin cookie.
    cookieJar.clear();
    const request = () => new Request(String(url), { headers: { host: "localhost:3000" } });
    expect((await openSupportView(new Request(String(url), { headers: { host: `${fx.storeA.subdomain}.localhost` } }))).status).toBe(404);
    expect((await openSupportView(request())).headers.get("location")).toMatch(new RegExp(`/dashboard/stores/${a}$`));
    expect((await openSupportView(request())).status).toBe(410);

    expect(await checkPagePermission(a, "ORDERS_READ")).toMatchObject({ allowed: true, role: "SUPPORT" });
    for (const closed of ["INTEGRATIONS_READ", "BILLING_MANAGE", "STAFF_MANAGE", "SETTINGS_WRITE", "CATALOG_WRITE"] as const) expect((await checkPagePermission(a, closed)).allowed).toBe(false);
    await expect(checkPagePermission(fx.storeB.id, "ORDERS_READ")).rejects.toThrow("REDIRECT:/login");
    // Even when the owner is signed in in the same browser.
    session.id = fx.storeA.ownerId;
    expect((await createCategoryAction(a, none, form({ name: "Sneaky" }))).error).toMatch(/Nothing can be changed/);
    await expect(exportCustomers(new Request("http://x"), { params: Promise.resolve({ storeId: a }) })).rejects.toThrow(/Nothing can be changed or downloaded/);
    session.id = "";
    const seen = await prisma.activityLog.findFirstOrThrow({ where: { storeId: a, action: "SUPPORT_VIEW_STARTED" } });
    expect(seen.metadata).toEqual({ reason: "Ticket 12", minutes: 30 });

    const kept = [...cookieJar.entries()];
    await expect(endSupportViewAction()).rejects.toThrow("REDIRECT:/login");
    for (const [k, v] of kept) cookieJar.set(k, v);
    await expect(checkPagePermission(a, "ORDERS_READ")).rejects.toThrow("REDIRECT:/login");
    expect(await record("SUPPORT_VIEW_ENDED")).toMatchObject({ targetId: a });
  });

  it("the whole platform: plans keep the old price for those who pay, news reach merchants, one template stays", async () => {
    await enter("root");
    const plan = await prisma.plan.findUniqueOrThrow({ where: { key: "starter" } });
    const values = { name: plan.name, price: "599", yearly: "5990", features: "One\nTwo\n", maxProducts: "60", maxStaff: "2", analyticsHistoryDays: "30" };
    expect((await admin.savePlanAction(plan.id, none, form({ ...values, price: "abc" }))).error).toMatch(/Price a month/);
    expect((await admin.savePlanAction(plan.id, none, form(values))).error).toBeNull();
    expect(await prisma.plan.findUniqueOrThrow({ where: { id: plan.id } })).toMatchObject({ priceInPaise: 59900, features: ["One", "Two"], entitlements: { maxProducts: 60, customDomain: false } });
    await prisma.plan.update({ where: { id: plan.id }, data: { priceInPaise: plan.priceInPaise, yearlyPriceInPaise: plan.yearlyPriceInPaise, features: plan.features as object, entitlements: plan.entitlements as object } });
    expect((await admin.createPlatformAnnouncementAction(none, form({ title: `News ${run}`, body: "Hello" }))).error).toBeNull();

    const failed = await prisma.webhookEventLog.create({ data: { provider: "razorpay-billing", eventId: `adm_${run}`, eventType: "subscription.updated", status: "FAILED", payload: { type: "subscription.updated", providerSubscriptionId: "none", at: new Date().toISOString(), charge: null } } });
    expect((await admin.retryWebhookEventAction(failed.id)).error).toBeNull();
    expect((await prisma.webhookEventLog.findUniqueOrThrow({ where: { id: failed.id } })).status).toBe("IGNORED");
    expect((await admin.retryWebhookEventAction(failed.id)).error).toMatch(/not failed/);
    await prisma.webhookEventLog.delete({ where: { id: failed.id } });

    const made = await admin.createAdminUserAction(none, form({ email: mail("new"), name: "New", role: "SUPPORT" }));
    const password = made.success!.match(/only now: (\S+)/)![1];
    expect(await bcrypt.compare(password, (await prisma.adminUser.findUniqueOrThrow({ where: { email: mail("new") } })).passwordHash)).toBe(true);
    expect(JSON.stringify(await record("ADMIN_CREATED"))).not.toContain(password);
  });
});
