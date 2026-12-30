import { createHash } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { cookieJar, useBrowser, visitStore } from "../lib/request-context";
import { createTwoStoreFixture, type TwoStoreFixture } from "../fixtures/two-stores";

/** Phase 14: purchases from the server, IN-25, IN-34 and consent (IN-29). Google and Meta are played by the test. */
const session = vi.hoisted(() => ({ id: "" }));
vi.mock("next/headers", async () => (await import("../lib/request-context")).nextHeadersMock);
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), unstable_cache: () => () => Promise.reject(new Error("incrementalCache missing")) })); // as in the worker
vi.mock("@/lib/auth", () => ({ auth: async () => (session.id ? { user: session } : null) }));

import { saveAnalyticsIntegrationAction, takePurchaseEventAction, updatePrivacySettingsAction } from "@/lib/actions/tracking-actions";
import { grantOrderAccess } from "@/lib/order-access";
import { readAttribution } from "@/lib/tracking/purchase";
import { sendDuePurchases } from "@/lib/tracking/server";

type Sent = { url: URL; body: any }; // eslint-disable-line @typescript-eslint/no-explicit-any
const sha = (t: string) => createHash("sha256").update(t).digest("hex");
const TOKEN = "EAAsecretTOKEN123";

describe("Purchases sent from the server", () => {
  let fx: TwoStoreFixture;
  let a: string;
  let sent: Sent[] = [];
  let answer: () => Response = () => new Response(null, { status: 204 });
  const start = Date.now();
  const at = (minutes: number) => new Date(start + minutes * 60_000);
  const save = (provider: "GA4" | "META_PIXEL" | "GTM", id: string, more = {}) => saveAnalyticsIntegrationAction(a, { provider, id, isEnabled: true, ...more });
  const store = () => prisma.store.findUniqueOrThrow({ where: { id: a } });
  const order = async (attribution: object | null = { consent: "yes" }, over = {}, storeId = a) =>
    prisma.order.create({
      data: {
        storeId, orderNumber: `SP-${Math.random().toString(36).slice(2)}`, status: "CONFIRMED", paymentMethod: "COD", paymentStatus: "COD_PENDING", customerName: "Asha Rao", customerEmail: " Asha@Server.test", customerPhone: "+919800000001", shippingAddress: { city: "Pune" }, placedAt: at(-5),
        subtotalInPaise: 100000, totalInPaise: 105000, shippingInPaise: 5000, ...(attribution ? { attribution } : {}), items: { create: { productNameSnapshot: "Saree", priceInPaiseSnapshot: 100000, quantity: 1 } }, ...over,
      },
    });
  const notes = async (id: string) => (await prisma.order.findUniqueOrThrow({ where: { id } })).attribution as Record<string, unknown>;

  beforeAll(async () => {
    fx = await createTwoStoreFixture("srv");
    a = fx.storeA.id;
  });
  beforeEach(async () => {
    session.id = fx.storeA.ownerId;
    cookieJar.clear();
    visitStore(fx.storeA.subdomain);
    sent = [];
    answer = () => new Response(null, { status: 204 });
    vi.stubGlobal("fetch", async (url: string, init: { body: string }) => {
      sent.push({ url: new URL(url), body: JSON.parse(init.body) });
      return answer();
    });
    await prisma.order.deleteMany({ where: { storeId: { in: [a, fx.storeB.id] } } });
    await prisma.merchantIntegration.deleteMany({ where: { storeId: a } });
  });
  afterEach(() => vi.unstubAllGlobals());
  afterAll(async () => {
    await prisma.order.deleteMany({ where: { storeId: { in: [a, fx.storeB.id] } } });
    await fx.cleanup();
  });

  it("nothing goes out without a key; the key is kept secret and can be taken away", async () => {
    await save("GA4", "G-ABC123DEF4");
    await order();
    expect(await sendDuePurchases(at(0))).toEqual({ sent: 0, failed: 0 });
    expect((await save("GA4", "G-ABC123DEF4", { secret: "has space" })).error).toMatch(/no spaces/);
    expect((await save("META_PIXEL", "123456789012345", { secret: TOKEN })).error).toBeNull();
    const row = () => prisma.merchantIntegration.findFirstOrThrow({ where: { storeId: a, provider: "META_PIXEL" } });
    expect(JSON.stringify(await row())).not.toContain("secretTOKEN");
    const before = (await row()).credentialsEnc;
    await save("META_PIXEL", "123456789012345");
    expect((await row()).credentialsEnc).toBe(before);
    expect(JSON.stringify(await prisma.activityLog.findMany({ where: { storeId: a } }))).not.toContain("TOKEN123");
    await save("META_PIXEL", "123456789012345", { removeSecret: true });
    expect((await row()).credentialsEnc).toBe("");
  });

  it("Google hears of each sale once, from the server only", async () => {
    await save("GA4", "G-ABC123DEF4", { secret: "ga-key" });
    const o = await order({ consent: "yes", gaClient: "11.22", gaSession: "1700000000" });
    await grantOrderAccess(a, o.id);
    expect(await takePurchaseEventAction(fx.storeA.subdomain, o.id)).toMatchObject({ type: "order_placed" }); // for Meta; the page leaves Google out
    const runs = await Promise.all([sendDuePurchases(at(0)), sendDuePurchases(at(0))]);
    expect(runs.reduce((s, r) => s + r.sent, 0)).toBe(1);
    expect(sent).toHaveLength(1);
    expect(sent[0].url.searchParams.get("api_secret")).toBe("ga-key");
    expect(sent[0].body).toMatchObject({ client_id: "11.22", events: [{ name: "purchase", params: { transaction_id: o.orderNumber, value: 1050, currency: "INR", session_id: "1700000000" } }] });
    expect(JSON.stringify(sent[0].body)).not.toMatch(/asha|98000|pune/i);
    await sendDuePurchases(at(60));
    expect(sent).toHaveLength(1);
  });

  it("a sale the browser reported before there was a key is not sent again", async () => {
    await save("GA4", "G-ABC123DEF4");
    const o = await order();
    await grantOrderAccess(a, o.id);
    expect(await takePurchaseEventAction(fx.storeA.subdomain, o.id)).not.toBeNull();
    await save("GA4", "G-ABC123DEF4", { secret: "ga-key" });
    expect(await sendDuePurchases(at(0))).toEqual({ sent: 0, failed: 0 });
  });

  it("Meta gets the same event id as the browser, contact details only scrambled, and what was kept for it goes", async () => {
    await save("META_PIXEL", "123456789012345", { secret: TOKEN });
    const o = await order({ consent: "yes", fbp: "fb.1.1.2", agent: "Test Browser", address: "203.0.113.9" });
    await sendDuePurchases(at(0));
    expect(sent[0].url.href).toBe("https://graph.facebook.com/v27.0/123456789012345/events");
    expect(sent[0].body.data[0]).toMatchObject({ event_name: "Purchase", event_id: `purchase:${o.id}`, action_source: "website", event_source_url: expect.stringContaining("/checkout"), user_data: { em: [sha("asha@server.test")], ph: [sha("919800000001")], fbp: "fb.1.1.2", client_user_agent: "Test Browser", client_ip_address: "203.0.113.9" } });
    expect(JSON.stringify(sent[0].body)).not.toMatch(/asha|98000/i);
    expect(await notes(o.id)).toEqual({ consent: "yes", fbp: "fb.1.1.2", "sent:META_PIXEL": expect.any(String) });
  });

  it("only with consent, only real orders of this store, only while the service still takes them", async () => {
    await save("GA4", "G-ABC123DEF4", { secret: "ga-key" });
    await order({ consent: "no" });
    const unasked = await order({ consent: null });
    await order(null);
    await order({ consent: "yes" }, { status: "PENDING_PAYMENT" });
    await order({ consent: "yes" }, { source: "MANUAL" });
    await order({ consent: "yes" }, { placedAt: at(-72 * 60) });
    await order({ consent: "yes" }, {}, fx.storeB.id);
    await sendDuePurchases(at(0));
    expect(sent).toEqual([]);
    await updatePrivacySettingsAction(a, false);
    await sendDuePurchases(at(0));
    expect(sent.map((s) => s.body.events[0].params.transaction_id)).toEqual([unasked.orderNumber]);
    await updatePrivacySettingsAction(a, true);
    await save("GTM", "GTM-ABC1234");
    await order();
    await sendDuePurchases(at(0));
    expect(sent).toHaveLength(1);
  });

  it("a service that is down is asked again later; a refused key stops until there is a new one", async () => {
    await save("META_PIXEL", "123456789012345", { secret: TOKEN });
    const o = await order();
    answer = () => new Response("busy", { status: 503 });
    expect(await sendDuePurchases(at(0))).toEqual({ sent: 0, failed: 1 });
    expect(await sendDuePurchases(at(5))).toEqual({ sent: 0, failed: 0 });
    answer = () => Response.json({ error: { code: 190, message: "expired" } }, { status: 400 });
    expect(await sendDuePurchases(at(11))).toEqual({ sent: 0, failed: 1 });
    expect(await prisma.merchantIntegration.findFirstOrThrow({ where: { storeId: a } })).toMatchObject({ lastTestStatus: "ERROR", isEnabled: true });
    await sendDuePurchases(at(30));
    expect(sent).toHaveLength(2);
    await save("META_PIXEL", "123456789012345", { secret: "new-token" });
    answer = () => Response.json({ events_received: 1 });
    expect(await sendDuePurchases(at(40))).toEqual({ sent: 1, failed: 0 });
    expect(await notes(o.id)).toHaveProperty("sent:META_PIXEL");
  });

  it("remembers ids of the services only after a yes", async () => {
    await save("GA4", "G-ABC123DEF4");
    await save("META_PIXEL", "123456789012345", { secret: TOKEN });
    useBrowser("Test Browser");
    for (const [k, v] of [["_ga", "GA1.1.11.22"], ["_ga_ABC123DEF4", "GS2.1.s1700000000$o1$g0"], ["_fbp", "fb.1.1700000000.99"], ["_fbc", "<script>"]]) cookieJar.set(k, v);
    expect(await readAttribution(await store())).toEqual({ consent: null });
    cookieJar.set("shop_consent", "no");
    expect(await readAttribution(await store())).toEqual({ consent: "no" });
    cookieJar.set("shop_consent", "yes");
    expect(await readAttribution(await store())).toEqual({ consent: "yes", gaClient: "11.22", gaSession: "1700000000", fbp: "fb.1.1700000000.99", agent: "Test Browser" });
  });
});
