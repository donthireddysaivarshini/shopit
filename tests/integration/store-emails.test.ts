import { createHmac, randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { createTwoStoreFixture, type TwoStoreFixture } from "../fixtures/two-stores";

/** Phase 12: AC-NOT-01, 02, 04 and the settings page. */
const session = vi.hoisted(() => ({ id: "" }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), unstable_cache: () => () => Promise.reject(new Error("incrementalCache missing")) })); // as in the worker, which sends the emails
vi.mock("next/navigation", () => ({
  redirect: () => {
    throw new Error("NEXT_REDIRECT");
  },
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("@/lib/auth", () => ({ auth: async () => (session.id ? { user: session } : null) }));
vi.mock("@/lib/queues", async (original) => ({ ...(await original<object>()), getQueue: () => null }));

import { POST as emailWebhook } from "@/app/api/webhooks/email/[provider]/route";
import { previewNotificationAction, resendNotificationAction, resetNotificationTemplateAction, saveNotificationTemplateAction, sendTestNotificationAction, updateNotificationSettingAction, updateSenderAction } from "@/lib/actions/notification-actions";
import { clearCapturedEmails, getCapturedEmails } from "@/lib/email/provider";
import { moveStockTx, recordOpeningStockTx } from "@/lib/inventory";
import { queueLowStockEmails } from "@/lib/notifications/low-stock";
import { deliverNotification, sweepNotifications } from "@/lib/notifications/outbox";
import { ensureStoreThemeTx } from "@/lib/themes/store-themes";
import { verifyOrderAccessToken } from "@/lib/order-access";
import { cancelOrder } from "@/lib/orders/cancel";
import { moveReturn, refundReturn, requestReturn } from "@/lib/orders/returns";
import { addOrderEventTx, setOrderStatusTx } from "@/lib/orders/service";
import { createShipment, moveShipment } from "@/lib/orders/shipments";
import { applyPaymentResult } from "@/lib/payments/service";
import { resetMemoryRateLimitsForTests } from "@/lib/rate-limit";

const LATER = () => new Date(Date.now() + 60 * 60_000);

describe("Store emails", () => {
  let fx: TwoStoreFixture;
  let storeId: string;
  let owner: string;
  let n = 0;
  const STAFF = { type: "STAFF" } as const;

  async function order() {
    n += 1;
    const o = await prisma.order.create({
      data: {
        storeId, orderNumber: `SE-${Date.now()}-${n}`, status: "PENDING_PAYMENT", paymentMethod: "MOCK", customerName: "Asha <b>Rao", customerEmail: `asha${n}@se.test`, customerPhone: "+919800000001", shippingAddress: { addressLine: "1 Rd", city: "Pune", state: "Maharashtra", stateCode: "27", pincode: "411001" },
        subtotalInPaise: 100000, totalInPaise: 100000, items: { create: { productNameSnapshot: "Saree & blouse", priceInPaiseSnapshot: 50000, quantity: 2 } }, payments: { create: { storeId, purpose: "STOREFRONT_ORDER", provider: "MOCK", status: "PENDING", amountInPaise: 100000, merchantTransactionId: `se_${Date.now()}_${n}`, providerOrderId: `m${n}` } },
      },
      include: { payments: true, items: true },
    });
    const pay = () => applyPaymentResult(o.payments[0].id, { status: "COMPLETED", amountInPaise: 100000, currency: "INR", providerPaymentId: `p${n}`, method: "upi" }, "WEBHOOK");
    const logs = () => prisma.notificationLog.findMany({ where: { orderId: o.id }, orderBy: { createdAt: "asc" } });
    const types = async () => (await logs()).map((l) => l.eventType);
    return { ...o, pay, logs, types };
  }
  const paid = async () => {
    const o = await order();
    await o.pay();
    return o;
  };
  const mailsTo = (to: string) => getCapturedEmails().filter((m) => m.to === to);

  beforeAll(async () => {
    fx = await createTwoStoreFixture("mail");
    storeId = fx.storeA.id;
    owner = (await prisma.user.findUniqueOrThrow({ where: { id: fx.storeA.ownerId } })).email!;
    await prisma.merchantIntegration.create({ data: { storeId, provider: "MOCK", isEnabled: true, credentialsEnc: "", credentialMask: "" } });
    await prisma.storeProfile.create({ data: { storeId, businessLegalName: "Vana Pvt Ltd", supportEmail: "help@vana.test", registeredAddress: { addressLine: "5 Mill Rd", city: "Bengaluru", pincode: "560001" } } });
  });
  beforeEach(() => {
    session.id = fx.storeA.ownerId;
    clearCapturedEmails();
    resetMemoryRateLimitsForTests();
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await prisma.refund.deleteMany({ where: { storeId } });
    await prisma.order.deleteMany({ where: { storeId } });
    await fx.cleanup();
  });

  it("one paid order is one email each for customer and merchant, however often the news comes (AC-NOT-01)", async () => {
    const o = await order();
    await Promise.all([o.pay(), o.pay(), o.pay()]);
    expect((await o.types()).sort()).toEqual(["MERCHANT_NEW_ORDER", "ORDER_CONFIRMED"]);
    // Late enough to be found, too early to count as stuck (10 minutes).
    const soon = new Date(Date.now() + 5 * 60_000);
    await Promise.all([sweepNotifications(soon), sweepNotifications(soon), sweepNotifications(soon)]);
    const [mail, ...more] = mailsTo(o.customerEmail);
    expect(more).toEqual([]);
    expect(mail).toMatchObject({ subject: `Order ${o.orderNumber} is confirmed`, replyTo: "help@vana.test", fromName: expect.stringContaining("Fixture Store A") });
    for (const text of ["Hi Asha,", "2 × Saree & blouse: ₹1,000", "Total: ₹1,000", "Sold by Vana Pvt Ltd", "5 Mill Rd, Bengaluru, 560001"]) expect(mail.text).toContain(text);
    expect(mail.html).toContain("Saree &amp; blouse");
    // The button opens this order without a login, and the link is not kept in the list.
    const token = /access\?t=([\w.-]+)/.exec(mail.text)![1];
    expect(verifyOrderAccessToken({ id: o.id, storeId, accessVersion: 1 }, token)).toBe(true);
    expect(JSON.stringify(await o.logs())).not.toContain(token);
    expect(mailsTo(owner)).toMatchObject([{ subject: `New order ${o.orderNumber}: ₹1,000`, fromName: "Shopit" }]);
    expect((await o.logs()).every((l) => l.status === "SENT" && l.sentAt)).toBe(true);
  });

  it("a fashion shop writes with its own colour, logo and name", async () => {
    const template = await prisma.template.findUniqueOrThrow({ where: { key: "fashion" } });
    const before = await prisma.store.findUniqueOrThrow({ where: { id: storeId } });
    await prisma.store.update({ where: { id: storeId }, data: { templateId: template.id } });
    await prisma.$transaction((tx) => ensureStoreThemeTx(tx, storeId, "fashion"));
    const theme = await prisma.storeTheme.findUniqueOrThrow({ where: { storeId_templateKey_role: { storeId, templateKey: "fashion", role: "PUBLISHED" } } });
    const document = theme.document as unknown as { settings: { colors: Record<string, string> } };
    document.settings.colors = { ...document.settings.colors, primary: "#7a1f3d" };
    await prisma.storeTheme.update({ where: { id: theme.id }, data: { document: document as object } });
    const o = await paid();
    await sweepNotifications(LATER());
    expect((await o.logs()).map((l) => [l.status, l.errorMessage])).toEqual([["SENT", null], ["SENT", null]]);
    expect(mailsTo(o.customerEmail)[0].html).toContain("background:#7a1f3d;color:#ffffff");
    await prisma.store.update({ where: { id: storeId }, data: { templateId: before.templateId } });
  });

  it("when the change is undone there is no email", async () => {
    const o = await order();
    await expect(prisma.$transaction(async (tx) => {
      await setOrderStatusTx(tx, o, "PAID", { actor: STAFF, message: "x" });
      await setOrderStatusTx(tx, { ...o, status: "PAID" }, "CONFIRMED", { actor: STAFF, message: "x" });
      throw new Error("undo");
    })).rejects.toThrow("undo");
    expect(await o.types()).toEqual([]);
  });

  it("a failed payment waits, and is left out when the shopper has paid by then", async () => {
    const o = await order();
    await applyPaymentResult(o.payments[0].id, { status: "FAILED" }, "WEBHOOK");
    await sweepNotifications(new Date(Date.now() + 5 * 60_000));
    expect(mailsTo(o.customerEmail)).toEqual([]);
    await o.pay();
    const still = await order();
    await applyPaymentResult(still.payments[0].id, { status: "FAILED" }, "WEBHOOK");
    await sweepNotifications(LATER());
    expect((await o.logs()).find((l) => l.eventType === "PAYMENT_FAILED")).toMatchObject({ status: "SKIPPED", errorMessage: expect.stringContaining("paid or closed") });
    expect(mailsTo(still.customerEmail).map((m) => m.subject)).toEqual([`Your payment for order ${still.orderNumber} did not go through`]);
  });

  it("the whole way: shipped, delivered, returned and refunded, one email each with its own facts", async () => {
    const o = await paid();
    const { shipmentId } = await createShipment({ storeId, orderId: o.id, actor: STAFF, own: { courierName: "India Post", trackingNumber: "IP77", trackingUrl: null } });
    for (const to of ["PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY", "UNDELIVERED", "OUT_FOR_DELIVERY", "DELIVERED"] as const) await moveShipment({ storeId, shipmentId, to, actor: STAFF });
    const returnId = await requestReturn({ storeId, storeSettings: {}, orderId: o.id, items: [{ orderItemId: o.items[0].id, quantity: 1 }], type: "RETURN", reason: "Size or fit", note: "Too long", photoIds: [], actor: { type: "CUSTOMER" } });
    await moveReturn({ storeId, returnId, to: "APPROVED", actor: STAFF, note: "Send it to 5 Mill Rd." });
    await moveReturn({ storeId, returnId, to: "RECEIVED", actor: STAFF });
    await refundReturn({ storeId, returnId, amountInPaise: 50000, actorUserId: fx.storeA.ownerId });
    await sweepNotifications(LATER());
    const mails = mailsTo(o.customerEmail);
    expect(mails.map((m) => m.subject.replace(o.orderNumber, "N")).sort()).toEqual(["Order N arrives today", "Order N is confirmed", "Order N is on its way", "Order N was delivered", "We could not deliver order N", "We got your return request for order N", "Your return for order N arrived", "Your return for order N is approved", "₹500 is on its way back to you"].sort());
    expect(mails.find((m) => /on its way$/.test(m.subject))!.text).toContain("with India Post. Tracking number: IP77");
    expect(mails.find((m) => /approved/.test(m.subject))!.text).toContain("Your return is approved. Send it to 5 Mill Rd.");
    expect(mailsTo(owner).find((m) => /Return requested/.test(m.subject))!.text).toContain("Size or fit: Too long");
    // The refund was done at once, so "started" would only confuse.
    expect((await o.logs()).find((l) => l.eventType === "REFUND_STARTED")!.status).toBe("SKIPPED");
  });

  it("a cancelled order tells both sides with the reason", async () => {
    const o = await paid();
    await cancelOrder({ storeId, orderId: o.id, actor: { type: "CUSTOMER" }, reason: "Ordered by mistake", restock: true, refund: "FULL" });
    await sweepNotifications(LATER());
    expect(mailsTo(o.customerEmail).find((m) => /cancelled/.test(m.subject))!.text).toContain("Reason: Ordered by mistake");
    expect(mailsTo(owner).some((m) => m.subject === `Order ${o.orderNumber} was cancelled by the customer`)).toBe(true);
  });

  it("without a provider it is 'failed', and the order goes on all the same (AC-NOT-02, 04)", async () => {
    const o = await paid();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("DEV_EXPOSE_TOKENS", "");
    await sweepNotifications(LATER()).finally(() => vi.unstubAllEnvs());
    expect((await o.logs()).map((l) => [l.status, l.sentAt])).toEqual([["FAILED", null], ["FAILED", null]]);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe("CONFIRMED");
  });

  it("own texts, switches and sender are used; unknown placeholders and forced emails are refused", async () => {
    expect((await saveNotificationTemplateAction(storeId, "ORDER_CONFIRMED", { subject: "Thanks", body: "Your {{password}}" })).error).toMatch(/Unknown placeholder: \{\{password\}\}/);
    expect((await saveNotificationTemplateAction(storeId, "MERCHANT_NEW_ORDER", { subject: "Thanks", body: "Text" })).error).toMatch(/for customers/);
    expect((await saveNotificationTemplateAction(storeId, "ORDER_CONFIRMED", { subject: "Namaste {{customer_first_name}}", body: "<script>x</script> {{order_number}}" })).error).toBeNull();
    expect((await updateNotificationSettingAction(storeId, "ORDER_CONFIRMED", false)).error).toMatch(/cannot be switched off/);
    expect((await updateNotificationSettingAction(storeId, "MERCHANT_NEW_ORDER", false)).error).toBeNull();
    expect((await updateSenderAction(storeId, { senderName: "Vana", replyTo: "nonsense", alertEmail: "" })).error).toMatch(/address for answers/);
    expect((await updateSenderAction(storeId, { senderName: "Vana", replyTo: "hi@vana.test", alertEmail: "boss@vana.test" })).error).toBeNull();
    const preview = await previewNotificationAction(storeId, "ORDER_CONFIRMED", { subject: "Hello {{customer_first_name}}", body: "Unsaved" });
    expect(preview).toMatchObject({ error: null, subject: "Hello Asha", html: expect.stringContaining("Unsaved") });

    const o = await paid();
    await sweepNotifications(LATER());
    const [mail] = mailsTo(o.customerEmail);
    expect(mail).toMatchObject({ subject: "Namaste Asha", fromName: "Vana", replyTo: "hi@vana.test" });
    expect(mail.html).toContain("&lt;script&gt;");
    expect((await o.logs()).find((l) => l.audience === "MERCHANT")).toMatchObject({ recipient: "boss@vana.test", status: "SKIPPED", errorMessage: "Switched off in the settings." });

    expect((await sendTestNotificationAction(storeId, "ORDER_SHIPPED")).message).toBe(`Test email to ${owner}: sent.`);
    expect(mailsTo(owner)[0].subject).toBe("[Test] Order SC-10001 is on its way");
    await resetNotificationTemplateAction(storeId, "ORDER_CONFIRMED");
    const log = (await o.logs()).find((l) => l.eventType === "ORDER_CONFIRMED")!;
    expect((await resendNotificationAction(storeId, log.id)).error).toBeNull();
    expect(mailsTo(o.customerEmail).at(-1)!.subject).toBe(`Order ${o.orderNumber} is confirmed`);

    session.id = fx.storeB.ownerId;
    expect((await resendNotificationAction(fx.storeB.id, log.id)).error).toMatch(/cannot be sent again/);
    await expect(updateSenderAction(storeId, { senderName: "x", replyTo: "", alertEmail: "" })).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("an address that came back is not written to again; only signed messages count", async () => {
    vi.stubEnv("RESEND_WEBHOOK_SECRET", `whsec_${Buffer.from("top-secret").toString("base64")}`);
    const o = await paid();
    await sweepNotifications(LATER());
    const log = (await o.logs()).find((l) => l.eventType === "ORDER_CONFIRMED")!;
    await prisma.notificationLog.update({ where: { id: log.id }, data: { provider: "RESEND", providerMessageId: `re_${o.id}` } });
    const send = (type: string, over: { sign?: string; time?: number } = {}) => {
      const [id, time, body] = [randomUUID(), over.time ?? Math.floor(Date.now() / 1000), JSON.stringify({ type, data: { email_id: `re_${o.id}` } })];
      const signature = over.sign ?? createHmac("sha256", "top-secret").update(`${id}.${time}.${body}`).digest("base64");
      return emailWebhook(new Request("http://x.test", { method: "POST", body, headers: { "svix-id": id, "svix-timestamp": String(time), "svix-signature": `v1,AAAA v1,${signature}` } }), { params: Promise.resolve({ provider: "resend" }) }).then((r) => r.status);
    };
    const status = async () => (await prisma.notificationLog.findUniqueOrThrow({ where: { id: log.id } })).status;
    expect([await send("email.bounced", { sign: "AAAA" }), await send("email.bounced", { time: 1 }), await status()]).toEqual([401, 401, "SENT"]);
    expect([await send("email.bounced"), await send("email.delivered"), await status()]).toEqual([200, 200, "BOUNCED"]);
    vi.unstubAllEnvs();
    await cancelOrder({ storeId, orderId: o.id, actor: STAFF, reason: "Test", restock: true, refund: "NONE" });
    const next = (await o.logs()).find((l) => l.eventType === "ORDER_CANCELLED")!;
    expect(await deliverNotification(next.id)).toBe("SKIPPED");
  });

  it("low stock: one email a day with what fell to its limit since yesterday", async () => {
    const [low, fine] = await Promise.all(["Low", "Fine"].map((name) => prisma.product.create({ data: { storeId, name, slug: `${name}-${Date.now()}`, description: "d", priceInPaise: 100, inventory: 10, lowStockThreshold: 3 } })));
    await prisma.$transaction(async (tx) => {
      await recordOpeningStockTx(tx, storeId, [low.id, fine.id]);
      await moveStockTx(tx, { storeId, productId: low.id, delta: -8, reason: "MANUAL_ADJUSTMENT" });
      await moveStockTx(tx, { storeId, productId: fine.id, delta: -2, reason: "MANUAL_ADJUSTMENT" });
    });
    await queueLowStockEmails();
    await queueLowStockEmails();
    const logs = await prisma.notificationLog.findMany({ where: { storeId, eventType: "MERCHANT_LOW_STOCK" } });
    expect(logs).toHaveLength(1);
    expect(logs[0].payload).toEqual({ reason: "Low: 2 left" });
  });

  it("a step without an email writes none", async () => {
    const o = await order();
    await prisma.$transaction((tx) => addOrderEventTx(tx, o, { type: "NOTE_ADDED", message: "x", actor: STAFF, visible: true }));
    expect(await o.types()).toEqual([]);
  });
});
