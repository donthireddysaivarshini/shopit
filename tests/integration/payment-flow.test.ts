import { createHmac, randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { cookieJar, visitStore } from "../lib/request-context";
import { createTwoStoreFixture, type TwoStoreFixture } from "../fixtures/two-stores";

/** Phase 9: AC-PAY-01 to 08 through the real actions and routes, with a pretend Razorpay behind fetch. */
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
// CI has a Redis but no worker here, so the state of both is set by the test.
const redis = vi.hoisted(() => ({ mode: "none" as "none" | "silent" | "no-worker" | "ok", jobs: [] as unknown[] }));
vi.mock("@/lib/queues", async (original) => ({
  ...(await original<object>()),
  isWorkerAlive: async () => (redis.mode === "silent" ? new Promise(() => {}) : redis.mode === "ok"),
  getQueue: () => (redis.mode === "none" ? null : { add: async (_name: string, job: unknown) => redis.jobs.push(job) }),
}));
vi.mock("@/lib/auth", () => ({ auth: async () => (session.id ? { user: session } : null) }));

import { disconnectIntegrationAction, processOrderRefundAction, savePaymentIntegrationAction, setDefaultIntegrationAction, setPaymentMethodEnabledAction, testPaymentIntegrationAction } from "@/lib/actions/integration-actions";
import { confirmRazorpayPaymentAction, retryOrderPaymentAction } from "@/lib/actions/payment-actions";
import { POST as webhook } from "@/app/api/webhooks/payments/[provider]/[token]/route";
import { GET as paymentReturn } from "@/app/storefront/[subdomain]/order/[orderId]/payment-return/route";
import { reserveOrDeductStockTx } from "@/lib/inventory";
import { grantOrderAccess } from "@/lib/order-access";
import { startPaymentAttempt } from "@/lib/payments/attempts";
import { getStoreCheckoutPaymentOptions } from "@/lib/payments/integrations";
import { findLatePayments, settlePendingOrders, settlePendingRefunds } from "@/lib/payments/reconcile";
import { sweepWebhookEvents } from "@/lib/payments/webhooks";
import { resetMemoryRateLimitsForTests } from "@/lib/rate-limit";

const MINUTE = 60_000;
const NONE = { error: null, success: null };

/** Remembers orders, payments and refunds the way Razorpay does, also equal refund keys. */
const rzp = {
  mode: "ok" as "ok" | "down" | "refused",
  refundMode: "processed" as "processed" | "pending" | "timeout" | "rejected",
  payments: new Map<string, { id: string; status: string; amount: number; currency: string; method: string }[]>(),
  refunds: new Map<string, { id: string; status: string; amount: number }>(),
  orders: 0,
};
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
async function fakeRazorpay(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = String(input);
  if (!url.startsWith("https://api.razorpay.com/v1")) throw new Error(`Unexpected call: ${url}`);
  if (rzp.mode === "down") throw new TypeError("fetch failed");
  const path = url.slice("https://api.razorpay.com/v1".length);
  if (rzp.mode === "refused") return json(401, {});
  if (path === "/orders" && init?.method === "POST") return json(200, { id: `order_f${(rzp.orders += 1)}_${Date.now()}` });
  if (path === "/orders?count=1") return json(200, { items: [] });
  const order = /^\/orders\/([^/]+)\/payments$/.exec(path);
  if (order) return json(200, { items: rzp.payments.get(order[1]) ?? [] });
  if (/^\/payments\/[^/]+\/refund$/.test(path)) {
    if (rzp.refundMode === "rejected") return json(400, {});
    const key = new Headers(init?.headers).get("X-Refund-Idempotency")!;
    const refund = rzp.refunds.get(key) ?? { id: `rfnd_${rzp.refunds.size}_${Date.now()}`, status: rzp.refundMode === "pending" ? "pending" : "processed", amount: JSON.parse(String(init?.body)).amount };
    rzp.refunds.set(key, refund);
    if (rzp.refundMode === "timeout") throw new DOMException("timed out", "TimeoutError"); // it was made, but we never heard
    return json(200, refund);
  }
  const refund = /^\/refunds\/([^/]+)$/.exec(path);
  const known = refund && [...rzp.refunds.values()].find((r) => r.id === refund[1]);
  return known ? json(200, known) : json(404, {});
}

describe("Payments from the shop to the money back", () => {
  let fx: TwoStoreFixture;
  let storeId: string;
  let token: string;
  let secret: string;
  let n = 0;
  const outcome = (p: Promise<{ error: string | null }>) => p.then((r) => `error: ${r.error}`, (e: Error) => (e.message.startsWith("NEXT_REDIRECT:") ? e.message.slice(14) : Promise.reject(e)));
  const keys = (over: Record<string, string> = {}) => {
    const fd = new FormData();
    for (const [k, v] of Object.entries({ isEnabled: "on", isTestMode: "true", keyId: "rzp_test_abc", keySecret: "very-secret-key", ...over })) fd.set(k, v);
    return fd;
  };

  async function open(stock = 5) {
    n += 1;
    const product = await prisma.product.create({ data: { storeId, name: `F${n}`, slug: `f${n}`, description: "d", priceInPaise: 50000, inventory: stock } });
    const order = await prisma.order.create({
      data: {
        storeId, orderNumber: `PF-${Date.now()}-${n}`, paymentMethod: "RAZORPAY", customerName: "A", customerEmail: "a@flow.test", customerPhone: "+919800000001", shippingAddress: {}, subtotalInPaise: 50000, totalInPaise: 50000,
        items: { create: { productId: product.id, productNameSnapshot: "F", priceInPaiseSnapshot: 50000, quantity: 1 } },
        payments: { create: { storeId, purpose: "STOREFRONT_ORDER", provider: "RAZORPAY", status: "INITIATED", amountInPaise: 50000, merchantTransactionId: `mt_f_${Date.now()}_${n}` } },
      },
      include: { payments: true },
    });
    await prisma.$transaction((tx) => reserveOrDeductStockTx(tx, { storeId, orderId: order.id, lines: [{ productId: product.id, quantity: 1 }], immediateDeduct: false }));
    await grantOrderAccess(storeId, order.id);
    const started = await startPaymentAttempt({ storeId, orderId: order.id, paymentId: order.payments[0].id, orderPageUrl: "http://x.test/order", returnUrl: "http://x.test/back" });
    const latest = () => prisma.payment.findFirstOrThrow({ where: { orderId: order.id }, orderBy: { createdAt: "desc" } });
    const row = () => prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: { payments: { orderBy: { createdAt: "asc" } }, events: true, refunds: { orderBy: { createdAt: "asc" } } } });
    const stockLeft = async () => (await prisma.product.findUniqueOrThrow({ where: { id: product.id } })).inventory;
    /** What Razorpay knows about the newest try. */
    const at = async (status: "captured" | "failed", amount = 50000) => {
      const id = (await latest()).providerOrderId!;
      rzp.payments.set(id, [{ id: `pay_${id}`, status, amount, currency: "INR", method: "upi" }]);
      return id;
    };
    const age = async (minutes: number, holdOver: boolean) => {
      const placedAt = new Date(Date.now() - minutes * MINUTE);
      await prisma.order.update({ where: { id: order.id }, data: { placedAt } });
      if (holdOver) await prisma.stockReservation.updateMany({ where: { orderId: order.id }, data: { expiresAt: new Date(placedAt.getTime() + 30 * MINUTE) } });
    };
    return { id: order.id, started, latest, row, stockLeft, at, age };
  }
  async function paidOrder() {
    const o = await open();
    await o.at("captured");
    await o.age(20, false);
    await settlePendingOrders();
    expect((await o.row()).status).toBe("CONFIRMED");
    return o;
  }
  const send = (body: string, over: { signature?: string; id?: string; token?: string; provider?: string } = {}) =>
    webhook(
      new Request("http://localhost:3000/api/webhooks/payments", { method: "POST", body, headers: { "x-razorpay-signature": over.signature ?? createHmac("sha256", secret).update(body).digest("hex"), "x-razorpay-event-id": over.id ?? randomUUID() } }),
      { params: Promise.resolve({ provider: over.provider ?? "razorpay", token: over.token ?? token }) },
    ).then((r) => r.status);
  const captured = (orderId: string, amount = 50000) => JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { id: `pay_${orderId}`, order_id: orderId, amount, currency: "INR", status: "captured", method: "upi" } } } });

  beforeAll(async () => {
    vi.stubGlobal("fetch", vi.fn(fakeRazorpay));
    fx = await createTwoStoreFixture("flow");
    storeId = fx.storeA.id;
    session.id = fx.storeA.ownerId;
    const saved = await savePaymentIntegrationAction(storeId, "RAZORPAY", NONE, keys());
    expect(saved).toMatchObject({ error: null, success: "Connected and saved." });
    token = saved.webhook!.url.split("/").pop()!;
    secret = saved.webhook!.fields[0].value;
  });
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    Object.assign(rzp, { mode: "ok", refundMode: "processed" });
    session.id = fx.storeA.ownerId;
    cookieJar.clear();
    visitStore(fx.storeA.subdomain);
    resetMemoryRateLimitsForTests();
  });
  afterAll(async () => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    await prisma.refund.deleteMany({ where: { storeId } });
    await prisma.order.deleteMany({ where: { storeId } });
    await fx.cleanup();
  });

  describe("connecting", () => {
    it("keeps the keys encrypted, shows the webhook secret once, and never replaces it by accident", async () => {
      const row = await prisma.merchantIntegration.findUniqueOrThrow({ where: { storeId_provider: { storeId, provider: "RAZORPAY" } } });
      expect(JSON.stringify(row)).not.toContain("very-secret-key");
      expect(JSON.stringify(row)).not.toContain(secret);
      expect(row).toMatchObject({ isDefault: true, publicConfig: { keyId: "rzp_test_abc" }, webhookToken: token, lastTestStatus: "OK" });
      const again = await savePaymentIntegrationAction(storeId, "RAZORPAY", NONE, keys({ keySecret: "" }));
      expect(again).toMatchObject({ error: null, webhook: undefined });
      expect(await send(captured("order_unknown"))).toBe(200); // the old secret still works
    });

    it("does not save keys that are refused or belong to the other mode, and staff may not save", async () => {
      expect((await savePaymentIntegrationAction(storeId, "RAZORPAY", NONE, keys({ keyId: "rzp_live_abc" }))).error).toMatch(/rzp_test_/);
      rzp.mode = "refused";
      expect((await savePaymentIntegrationAction(storeId, "RAZORPAY", NONE, keys({ keyId: "rzp_test_wrong" }))).error).toMatch(/refused/);
      expect((await prisma.merchantIntegration.findUniqueOrThrow({ where: { webhookToken: token } })).publicConfig).toEqual({ keyId: "rzp_test_abc" });
      session.id = fx.storeB.ownerId;
      const other = [await savePaymentIntegrationAction(storeId, "RAZORPAY", NONE, keys()).catch(() => ({ error: "blocked" })), await disconnectIntegrationAction(storeId, "RAZORPAY").catch(() => ({ error: "blocked" })), await setDefaultIntegrationAction(storeId, "RAZORPAY").catch(() => ({ error: "blocked" }))];
      expect(other.every((r) => r.error)).toBe(true);
    });

    it("refused keys hide the method and tell the owner once; working keys bring it back (AC-PAY-08)", async () => {
      rzp.mode = "refused";
      expect([(await open()).started.kind, (await open()).started.kind]).toEqual(["NOT_STARTED", "NOT_STARTED"]);
      expect(await getStoreCheckoutPaymentOptions(storeId, 50000)).toEqual([]);
      expect(await prisma.notificationLog.count({ where: { storeId, eventType: "MERCHANT_KEYS_REFUSED" } })).toBe(1);
      rzp.mode = "ok";
      expect((await testPaymentIntegrationAction(storeId, "RAZORPAY")).ok).toBe(true);
      expect((await getStoreCheckoutPaymentOptions(storeId, 50000)).map((o) => o.provider)).toEqual(["RAZORPAY"]);
    });

    it("can be switched off with refused keys, keeps the keys, and comes back; other stores notice nothing", async () => {
      const row = () => prisma.merchantIntegration.findUniqueOrThrow({ where: { webhookToken: token } });
      const offered = async (id = storeId) => (await getStoreCheckoutPaymentOptions(id, 50000)).map((o) => o.provider);
      const keysBefore = (await row()).credentialsEnc;
      await setPaymentMethodEnabledAction(fx.storeB.id, "COD", true).catch(() => null); // not their store: refused
      const waiting = await open();
      rzp.mode = "refused";
      expect(await setPaymentMethodEnabledAction(storeId, "RAZORPAY", false)).toEqual({ error: null });
      expect(await row()).toMatchObject({ isEnabled: false, credentialsEnc: keysBefore });
      expect(await offered()).toEqual([]);
      expect((await setPaymentMethodEnabledAction(storeId, "RAZORPAY", true)).error).toMatch(/Not switched on/);
      expect((await row()).isEnabled).toBe(false);
      // A payment that had begun is still finished, or the money would be lost.
      rzp.mode = "ok";
      expect(await send(captured(await waiting.at("captured")))).toBe(200);
      await vi.waitFor(async () => expect((await waiting.row()).paymentStatus).toBe("PAID"), { timeout: 10_000 });
      expect(await setPaymentMethodEnabledAction(storeId, "RAZORPAY", true)).toEqual({ error: null });
      expect(await offered()).toEqual(["RAZORPAY"]);
      // Saving keys again does not switch anything.
      await setPaymentMethodEnabledAction(storeId, "RAZORPAY", false);
      const again = keys({ keySecret: "" });
      again.delete("isEnabled");
      expect((await savePaymentIntegrationAction(storeId, "RAZORPAY", NONE, again)).error).toBeNull();
      expect((await row()).isEnabled).toBe(false);
      await setPaymentMethodEnabledAction(storeId, "RAZORPAY", true);

      expect(await setPaymentMethodEnabledAction(storeId, "COD", true)).toEqual({ error: null });
      expect(await offered()).toEqual(["RAZORPAY", "COD"]);
      expect(await offered(fx.storeB.id)).toEqual([]);
      expect(await setPaymentMethodEnabledAction(storeId, "COD", false)).toEqual({ error: null });
      expect((await setPaymentMethodEnabledAction(storeId, "PHONEPE", true)).error).toMatch(/Enter your keys/);
      await prisma.merchantIntegration.create({ data: { storeId, provider: "PHONEPE", isEnabled: true, credentialsEnc: "", credentialMask: "" } });
      expect(await offered()).toEqual(["RAZORPAY"]); // switched on without keys is not a way to pay
      await prisma.merchantIntegration.deleteMany({ where: { storeId, provider: { in: ["PHONEPE", "COD"] } } });
    });

    it("cannot be disconnected while somebody is paying", async () => {
      await open();
      expect((await disconnectIntegrationAction(storeId, "RAZORPAY")).error).toMatch(/still open/);
      expect((await prisma.merchantIntegration.findUniqueOrThrow({ where: { webhookToken: token } })).credentialsEnc).not.toBe("");
    });
  });

  describe("messages from the provider", () => {
    it("the same message ten times confirms once", async () => {
      const o = await open();
      const body = captured(await o.at("captured"));
      expect(await Promise.all(Array.from({ length: 10 }, () => send(body, { id: `evt_${o.id}` })))).toEqual(Array(10).fill(200));
      const row = await o.row();
      expect(row).toMatchObject({ status: "CONFIRMED", paymentStatus: "PAID" });
      expect(row.events.filter((e) => e.type === "PAYMENT_CONFIRMED")).toHaveLength(1);
      expect(await o.stockLeft()).toBe(4);
      expect(await prisma.webhookEventLog.count({ where: { storeId, eventId: `evt_${o.id}` } })).toBe(1);
    });

    it.each([["silent", "CONFIRMED", 0], ["no-worker", "CONFIRMED", 0], ["ok", "PENDING_PAYMENT", 1]] as const)("Redis %s: the order is %s and %i job waits", async (mode, status, jobs) => {
      const o = await open();
      const id = await o.at("captured");
      Object.assign(redis, { mode, jobs: [] });
      try {
        expect(await send(captured(id))).toBe(200);
      } finally {
        redis.mode = "none";
      }
      expect((await o.row()).status).toBe(status);
      expect(redis.jobs).toHaveLength(jobs);
    });

    it("refuses a false signature, an unknown address and a huge message", async () => {
      const o = await open();
      const body = captured(await o.at("captured"));
      expect(await send(body, { signature: "0".repeat(64) })).toBe(401);
      expect(await send(body, { token: "nobody" })).toBe(404);
      expect(await send(body, { provider: "phonepe" })).toBe(404);
      expect(await send(body + " ".repeat(256 * 1024))).toBe(413);
      expect((await o.row()).status).toBe("PENDING_PAYMENT");
    });

    it("a message signed by another store cannot touch this order", async () => {
      session.id = fx.storeB.ownerId;
      const other = await savePaymentIntegrationAction(fx.storeB.id, "RAZORPAY", NONE, keys());
      const o = await open();
      const body = captured(await o.at("captured"));
      const signature = createHmac("sha256", other.webhook!.fields[0].value).update(body).digest("hex");
      expect(await send(body, { signature })).toBe(401);
      expect(await send(body, { signature, token: other.webhook!.url.split("/").pop() })).toBe(200);
      expect((await o.row()).status).toBe("PENDING_PAYMENT");
    });

    it("Razorpay's own answer wins over the message, and a wrong amount never confirms", async () => {
      const o = await open();
      const id = await o.at("captured", 100);
      expect(await send(captured(id))).toBe(200);
      expect(await o.row()).toMatchObject({ status: "PENDING_PAYMENT" });
      expect((await o.row()).events.map((e) => e.type)).toContain("PAYMENT_MISMATCH");
    });

    it("a saved message whose job was lost is worked on later", async () => {
      const o = await open();
      const id = await o.at("captured");
      await prisma.webhookEventLog.create({ data: { storeId, provider: "razorpay", eventId: `lost_${o.id}`, eventType: "payment.captured", status: "RECEIVED", receivedAt: new Date(Date.now() - 5 * MINUTE), payload: { merchantTransactionId: "", providerOrderId: id, status: "COMPLETED", amountInPaise: 50000, currency: "INR" } } });
      await sweepWebhookEvents();
      expect((await o.row()).status).toBe("CONFIRMED");
    });
  });

  describe("without a message", () => {
    it("a payment nobody told us about is found by the check (AC-PAY-02)", async () => {
      const o = await paidOrder();
      expect(await o.stockLeft()).toBe(4);
    });

    it("a provider that does not answer never fails the order before a day is over", async () => {
      const o = await open();
      await o.age(60, true);
      rzp.mode = "down";
      await settlePendingOrders();
      expect((await o.row()).status).toBe("PENDING_PAYMENT");
      await o.age(26 * 60, true);
      await settlePendingOrders();
      expect(await o.row()).toMatchObject({ status: "FAILED", paymentStatus: "FAILED" });
      expect(await o.stockLeft()).toBe(5);
    });

    it("money that arrives after closing is kept aside, the owner is told once, and it can go back", async () => {
      const o = await open();
      await o.age(60, true);
      await settlePendingOrders();
      expect((await o.row()).status).toBe("FAILED");
      await o.at("captured");
      await findLatePayments();
      await findLatePayments();
      const row = await o.row();
      expect(row.status).toBe("FAILED");
      expect(row.payments[0]).toMatchObject({ status: "SUCCESS", isSurplus: true });
      expect(await prisma.notificationLog.count({ where: { storeId, eventType: "MERCHANT_SURPLUS_PAYMENT", dedupeKey: `surplus:${row.payments[0].id}` } })).toBe(1);
      expect((await processOrderRefundAction(storeId, o.id, { amountInPaise: 50000, reason: "Paid too late", method: "GATEWAY", key: randomUUID() })).status).toBe("PROCESSED");
    });
  });

  describe("the shopper", () => {
    const answer = (id: string, signature?: string) => ({ razorpayOrderId: id, razorpayPaymentId: `pay_${id}`, razorpaySignature: signature ?? createHmac("sha256", "very-secret-key").update(`${id}|pay_${id}`).digest("hex") });

    it("the browser alone never makes an order paid (AC-PAY-01)", async () => {
      const o = await open();
      expect(o.started.kind).toBe("WINDOW");
      const id = (await o.latest()).providerOrderId!;
      const confirm = (input: ReturnType<typeof answer>) => confirmRazorpayPaymentAction(fx.storeA.subdomain, o.id, input);
      expect((await confirm(answer(id, "0".repeat(64)))).error).toBeTruthy();
      expect(await confirm(answer(id))).toEqual({ error: null, status: "PENDING" }); // Razorpay knows of no payment
      expect((await o.row()).status).toBe("PENDING_PAYMENT");
      await o.at("captured");
      expect(await confirm(answer(id))).toEqual({ error: null, status: "PAID" });
      expect((await o.row()).status).toBe("CONFIRMED");
      cookieJar.clear();
      expect((await confirm(answer(id))).error).toMatch(/find this order/);
    });

    it("tries again on the same order, with one longer hold, and not after it is over (AC-PAY-06)", async () => {
      const o = await open();
      const retry = () => outcome(retryOrderPaymentAction(fx.storeA.subdomain, o.id, "RAZORPAY"));
      const hold = async (minutes?: number) => {
        if (minutes !== undefined) await prisma.stockReservation.updateMany({ where: { orderId: o.id }, data: { expiresAt: new Date(Date.now() + minutes * MINUTE) } });
        return (await prisma.stockReservation.findFirstOrThrow({ where: { orderId: o.id } })).expiresAt.getTime() - Date.now();
      };
      await o.at("failed");
      await hold(3);
      expect(await retry()).toMatch(/confirmation\?payment=open$/);
      expect(await hold()).toBeGreaterThan(14 * MINUTE);
      await hold(3);
      expect(await retry()).toMatch(/payment=open$/);
      expect(await hold()).toBeLessThan(4 * MINUTE);
      expect((await o.row()).payments).toHaveLength(3);
      await hold(-1);
      expect(await retry()).toMatch(/expired/);
      expect((await o.row()).payments).toHaveLength(3);
    });

    it("does not take money twice when the first try worked after all", async () => {
      const o = await open();
      await o.at("captured");
      expect(await outcome(retryOrderPaymentAction(fx.storeA.subdomain, o.id, "RAZORPAY"))).toMatch(/confirmation$/);
      expect((await o.row()).payments).toHaveLength(1);
      expect((await o.row()).status).toBe("CONFIRMED");
    });

    it("changes to cash on delivery with the fee in the total", async () => {
      const o = await open();
      expect(await outcome(retryOrderPaymentAction(fx.storeA.subdomain, o.id, "COD"))).toMatch(/isn't available/);
      const fd = new FormData();
      fd.set("isEnabled", "on");
      fd.set("feeRupees", "40");
      expect((await savePaymentIntegrationAction(storeId, "COD", NONE, fd)).success).toBe("COD settings saved.");
      expect(await outcome(retryOrderPaymentAction(fx.storeA.subdomain, o.id, "COD"))).toMatch(/confirmation$/);
      const row = await o.row();
      expect(row).toMatchObject({ status: "CONFIRMED", paymentMethod: "COD", paymentStatus: "COD_PENDING", codFeeInPaise: 4000, totalInPaise: 54000 });
      expect(row.payments.at(-1)).toMatchObject({ provider: "COD", amountInPaise: 54000 });
      expect(await o.stockLeft()).toBe(4);
    });

    it("coming back from a payment page asks the provider, and only for the own order", async () => {
      const o = await open();
      await o.at("captured");
      const back = () => paymentReturn(new Request("http://x.test/back?status=success", { headers: { host: `${fx.storeA.subdomain}.localhost:3000` } }), { params: Promise.resolve({ subdomain: fx.storeA.subdomain, orderId: o.id }) });
      const mine = new Map(cookieJar);
      cookieJar.clear();
      expect((await back()).status).toBe(404);
      expect((await o.row()).status).toBe("PENDING_PAYMENT");
      mine.forEach((v, k) => cookieJar.set(k, v));
      expect((await back()).status).toBe(303);
      expect((await o.row()).status).toBe("CONFIRMED");
    });
  });

  describe("money back (AC-PAY-03, 04)", () => {
    const refund = (orderId: string, amountInPaise: number, over: Partial<Parameters<typeof processOrderRefundAction>[2]> = {}) => processOrderRefundAction(storeId, orderId, { amountInPaise, reason: "Customer asked", method: "GATEWAY", key: randomUUID(), ...over });

    it("two clicks are one refund, parts add up, and never more than was paid", async () => {
      const o = await paidOrder();
      const key = randomUUID();
      const before = rzp.refunds.size;
      expect((await Promise.all([refund(o.id, 20000, { key }), refund(o.id, 20000, { key })])).every((r) => r.ok)).toBe(true);
      expect(rzp.refunds.size - before).toBe(1);
      expect((await o.row()).refunds).toHaveLength(1);
      expect((await o.row()).paymentStatus).toBe("PARTIALLY_REFUNDED");
      expect(await refund(o.id, 30001)).toMatchObject({ ok: false, message: expect.stringContaining("₹300.00") });
      expect((await Promise.all([refund(o.id, 30000), refund(o.id, 30000)])).filter((r) => r.ok)).toHaveLength(1);
      expect((await o.row()).paymentStatus).toBe("REFUNDED");
    });

    it("after a timeout it waits, asks again with the same key, and the money goes back once", async () => {
      const o = await paidOrder();
      const before = rzp.refunds.size;
      rzp.refundMode = "timeout";
      expect(await refund(o.id, 50000)).toMatchObject({ ok: true, status: "PENDING" });
      expect((await o.row()).paymentStatus).not.toBe("REFUNDED");
      rzp.refundMode = "processed";
      await settlePendingRefunds();
      expect((await o.row()).refunds.map((r) => r.status)).toEqual(["PROCESSED"]);
      expect((await o.row()).paymentStatus).toBe("REFUNDED");
      expect(rzp.refunds.size - before).toBe(1);
    });

    it("a refund the provider is working on finishes with its message", async () => {
      const o = await paidOrder();
      rzp.refundMode = "pending";
      expect((await refund(o.id, 50000)).status).toBe("PENDING");
      const row = (await o.row()).refunds[0];
      for (const r of rzp.refunds.values()) if (r.id === row.providerRefundId) r.status = "processed";
      expect(await send(JSON.stringify({ event: "refund.processed", payload: { refund: { entity: { id: row.providerRefundId, status: "processed" } } } }))).toBe(200);
      expect((await o.row()).refunds[0].status).toBe("PROCESSED");
    });

    it("a refused refund says so, leaves the money refundable, and a bank reference works instead", async () => {
      const o = await paidOrder();
      rzp.refundMode = "rejected";
      expect(await refund(o.id, 50000)).toMatchObject({ ok: false, status: "FAILED" });
      expect((await o.row()).paymentStatus).toBe("PAID");
      expect((await refund(o.id, 50000, { method: "MANUAL" })).message).toMatch(/reference/);
      expect(await refund(o.id, 50000, { method: "MANUAL", manualReference: "UTR1234567" })).toMatchObject({ ok: true, status: "PROCESSED" });
      expect((await o.row()).refunds.at(-1)).toMatchObject({ manualReference: "UTR1234567", method: "MANUAL" });
    });

    it("another store's owner cannot refund it", async () => {
      const o = await paidOrder();
      session.id = fx.storeB.ownerId;
      const result = await refund(o.id, 100).catch(() => ({ ok: false }));
      expect(result.ok).toBe(false);
      expect(await processOrderRefundAction(fx.storeB.id, o.id, { amountInPaise: 100, reason: "Not mine", method: "GATEWAY", key: randomUUID() })).toMatchObject({ ok: false });
      expect((await o.row()).refunds).toHaveLength(0);
    });
  });
});
