"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { logActivity } from "@/lib/audit";
import { ForbiddenError, requireStorePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { rupeesToPaise } from "@/lib/money";
import { tryIssueInvoiceTx } from "@/lib/gst/invoices";
import { refreshPaymentStatusTx } from "@/lib/orders/payment-status";
import { addOrderEventTx, lockOrderTx, ORDER_TX, OrderError, type Actor } from "@/lib/orders/service";
import { computeCredentialMask, buildPaymentAdapter, encryptIntegrationCredentials, encryptWebhookSecret, getDecryptedPaymentIntegration } from "@/lib/payments/integrations";
import { RefundError, refundOrder } from "@/lib/payments/refunds";
import type { CodSettings, PaymentProviderKey } from "@/lib/payments/types";
import { getWebhookOrigin } from "@/lib/request-origin";

export type IntegrationFormState = {
  error: string | null;
  success: string | null;
  /** Shown once, right after they were made. */
  webhook?: { url: string; fields: { label: string; value: string }[] };
};

const OFFERED: PaymentProviderKey[] = ["RAZORPAY", "PHONEPE", "COD", "MOCK"];
const bad = (error: string): IntegrationFormState => ({ error, success: null });
const amount = z.coerce.number().min(0).max(10_000_000);
const codSchema = z.object({ feeRupees: amount.default(0), minOrderRupees: amount.default(0), maxOrderRupees: amount.default(0) });

/** Signs in who saves; "INTEGRATIONS_WRITE" is the owner's right. */
async function allowed(storeId: string) {
  try {
    return { userId: (await requireStorePermission(storeId, "INTEGRATIONS_WRITE")).user.id, error: null } as const;
  } catch (err) {
    if (err instanceof ForbiddenError) return { userId: null, error: err.message } as const;
    throw err;
  }
}

export async function savePaymentIntegrationAction(storeId: string, providerRaw: string, _prev: IntegrationFormState, formData: FormData): Promise<IntegrationFormState> {
  void _prev;
  const who = await allowed(storeId);
  if (who.error !== null) return bad(who.error);
  const provider = providerRaw.toUpperCase() as PaymentProviderKey;
  if (!OFFERED.includes(provider)) return bad("Unsupported payment provider.");
  if (provider === "MOCK" && process.env.NODE_ENV === "production") return bad("Mock gateway cannot be enabled in production.");

  const isTestMode = formData.get("isTestMode") !== "false";
  const key = { storeId_provider: { storeId, provider } };
  // Keys and fees do not switch a method on or off; that is setPaymentMethodEnabledAction. Only the first keys do, because that is why they were entered.
  const before = await prisma.merchantIntegration.findUnique({ where: key, select: { isEnabled: true, credentialsEnc: true } });
  const isEnabled = formData.has("isEnabled") ? ["on", "true"].includes(String(formData.get("isEnabled"))) : (before?.isEnabled ?? false) || (["RAZORPAY", "PHONEPE"].includes(provider) && !before?.credentialsEnc);
  const saved = async (success: string, webhook?: IntegrationFormState["webhook"]): Promise<IntegrationFormState> => {
    await logActivity({ storeId, actorUserId: who.userId, action: "INTEGRATION_SAVED", entityType: "MerchantIntegration", metadata: { provider, isEnabled, isTestMode } });
    revalidatePath(`/dashboard/stores/${storeId}/payments`);
    return { error: null, success, webhook };
  };

  if (provider === "COD") {
    const parsed = codSchema.safeParse(Object.fromEntries([...formData].filter(([, v]) => v !== "")));
    if (!parsed.success) return bad("COD amounts must be 0 or greater.");
    const { feeRupees, minOrderRupees, maxOrderRupees } = parsed.data;
    const settings: CodSettings = { feeInPaise: rupeesToPaise(feeRupees), minOrderInPaise: rupeesToPaise(minOrderRupees), maxOrderInPaise: maxOrderRupees > 0 ? rupeesToPaise(maxOrderRupees) : undefined };
    const data = { isEnabled, settings, credentialMask: "Cash on Delivery" };
    await prisma.merchantIntegration.upsert({ where: key, create: { storeId, provider, isTestMode: false, ...data }, update: data });
    return saved("COD settings saved.");
  }
  if (provider === "MOCK") {
    await prisma.merchantIntegration.upsert({ where: key, create: { storeId, provider, isEnabled, credentialMask: "Dev Mock", webhookToken: randomBytes(16).toString("hex") }, update: { isEnabled } });
    return saved("MOCK integration saved.");
  }

  const known = await getDecryptedPaymentIntegration(storeId, provider);
  const old = (known?.credentials ?? {}) as Record<string, string>;
  const field = (name: string) => String(formData.get(name) ?? "").trim().slice(0, 200) || old[name] || "";
  const credentials: Record<string, string> = provider === "RAZORPAY" ? { keyId: field("keyId"), keySecret: field("keySecret") } : { clientId: field("clientId"), clientSecret: field("clientSecret"), clientVersion: field("clientVersion") || "1" };
  if (Object.values(credentials).some((v) => !v)) return bad(provider === "RAZORPAY" ? "Razorpay Key ID and Key Secret are required." : "PhonePe Client ID and Client Secret are required.");
  if (provider === "RAZORPAY" && !credentials.keyId.startsWith(isTestMode ? "rzp_test_" : "rzp_live_")) {
    return bad(isTestMode ? 'In test mode the Key ID starts with "rzp_test_".' : 'In live mode the Key ID starts with "rzp_live_".');
  }

  // Keys that do not work are not saved; a provider that does not answer does not block saving.
  const test = await buildPaymentAdapter(provider, credentials, isTestMode).testConnection();
  if (!test.ok && !test.unreachable) return bad(test.message);

  // Shopit makes the secrets of the messages, so nobody has to invent or copy weak ones.
  const renew = formData.get("renewWebhook") === "on";
  const hasSecret = provider === "RAZORPAY" ? Boolean(known?.webhookSecret || old.webhookSecret) : Boolean(old.webhookUsername && old.webhookPassword);
  const fields: { label: string; value: string }[] = [];
  let webhookSecretEnc = known?.row.webhookSecretEnc ?? null;
  if (provider === "RAZORPAY") {
    const secret = hasSecret && !renew ? (known?.webhookSecret ?? old.webhookSecret) : randomBytes(24).toString("hex");
    if (!hasSecret || renew) fields.push({ label: "Secret", value: secret });
    webhookSecretEnc = encryptWebhookSecret(storeId, provider, secret);
  } else if (hasSecret && !renew) Object.assign(credentials, { webhookUsername: old.webhookUsername, webhookPassword: old.webhookPassword });
  else {
    // PhonePe: a user name of 5 to 20 letters and digits, a password of 8 to 20 with both.
    Object.assign(credentials, { webhookUsername: `shopit${randomBytes(5).toString("hex")}`, webhookPassword: `a1${randomBytes(9).toString("hex")}` });
    fields.push({ label: "Username", value: credentials.webhookUsername }, { label: "Password", value: credentials.webhookPassword });
  }
  const webhookToken = known?.row.webhookToken ?? randomBytes(16).toString("hex");
  const others = await prisma.merchantIntegration.count({ where: { storeId, category: "PAYMENT", isDefault: true, provider: { not: provider } } });
  const data = {
    isEnabled, isTestMode, credentialsEnc: encryptIntegrationCredentials(storeId, provider, credentials), credentialMask: computeCredentialMask(provider, credentials), webhookSecretEnc, webhookToken,
    publicConfig: provider === "RAZORPAY" ? { keyId: credentials.keyId } : {}, isDefault: others === 0,
    lastTestedAt: new Date(), lastTestStatus: test.ok ? "OK" : null, lastTestError: test.ok ? null : test.message, consecutiveFailures: 0,
  };
  await prisma.merchantIntegration.upsert({ where: key, create: { storeId, provider, ...data }, update: data });
  return saved(test.ok ? "Connected and saved." : `Saved, but the connection could not be checked: ${test.message}`, fields.length > 0 ? { url: `${getWebhookOrigin()}/api/webhooks/payments/${provider.toLowerCase()}/${webhookToken}`, fields } : undefined);
}

/** Shows or hides a way to pay. Hiding always works, also with refused keys, and keeps the keys; payments that have begun are still finished. */
export async function setPaymentMethodEnabledAction(storeId: string, providerRaw: string, enabled: boolean): Promise<{ error: string | null }> {
  const who = await allowed(storeId);
  if (who.error !== null) return { error: who.error };
  const provider = String(providerRaw).toUpperCase() as PaymentProviderKey;
  if (!OFFERED.includes(provider) || (provider === "MOCK" && process.env.NODE_ENV === "production")) return { error: "Unsupported payment method." };
  const key = { storeId_provider: { storeId, provider } };
  const isEnabled = enabled === true;
  if (provider === "COD" || provider === "MOCK") {
    const mask = provider === "COD" ? "Cash on Delivery" : "Dev Mock";
    await prisma.merchantIntegration.upsert({ where: key, create: { storeId, provider, isEnabled, isTestMode: provider === "MOCK", credentialMask: mask, ...(provider === "MOCK" ? { webhookToken: randomBytes(16).toString("hex") } : {}) }, update: { isEnabled } });
  } else if (!isEnabled) {
    await prisma.merchantIntegration.updateMany({ where: { storeId, provider }, data: { isEnabled: false } });
  } else {
    const known = await getDecryptedPaymentIntegration(storeId, provider);
    if (!known?.row.credentialsEnc) return { error: "Enter your keys first and save them." };
    const test = await buildPaymentAdapter(provider, known.credentials, known.row.isTestMode).testConnection();
    const refused = !test.ok && !test.unreachable;
    await prisma.merchantIntegration.update({ where: key, data: { ...(refused ? {} : { isEnabled: true }), lastTestedAt: new Date(), lastTestStatus: test.ok ? "OK" : refused ? "ERROR" : null, lastTestError: test.ok ? null : test.message } });
    if (refused) return { error: `Not switched on: ${test.message}` };
  }
  await logActivity({ storeId, actorUserId: who.userId, action: "PAYMENT_METHOD_SWITCHED", entityType: "MerchantIntegration", metadata: { provider, isEnabled } });
  revalidatePath(`/dashboard/stores/${storeId}`, "layout");
  return { error: null };
}

export async function testPaymentIntegrationAction(storeId: string, providerRaw: string): Promise<{ ok: boolean; message: string }> {
  const who = await allowed(storeId);
  if (who.error !== null) return { ok: false, message: who.error };
  const provider = providerRaw.toUpperCase() as PaymentProviderKey;
  if (provider === "COD") return { ok: true, message: "COD does not require an external API connection." };
  const known = await getDecryptedPaymentIntegration(storeId, provider);
  if (!known) return { ok: false, message: `Save your ${provider} credentials first.` };
  const result = await buildPaymentAdapter(provider, known.credentials, known.row.isTestMode).testConnection();
  if (!result.unreachable) {
    await prisma.merchantIntegration.update({
      where: { id: known.row.id },
      data: { lastTestedAt: new Date(), lastTestStatus: result.ok ? "OK" : "ERROR", lastTestError: result.ok ? null : result.message, consecutiveFailures: result.ok ? 0 : { increment: 1 } },
    });
    revalidatePath(`/dashboard/stores/${storeId}/payments`);
  }
  const heard = provider === "MOCK" ? "" : known.row.lastWebhookAt ? " Messages from the provider arrive." : " No message from the provider has arrived yet: check the webhook address after your first test payment.";
  return { ok: result.ok, message: result.message + (result.ok ? heard : "") };
}

export async function setDefaultIntegrationAction(storeId: string, provider: string): Promise<{ error: string | null }> {
  const who = await allowed(storeId);
  if (who.error !== null) return { error: who.error };
  const row = await prisma.merchantIntegration.findFirst({ where: { storeId, provider, category: "PAYMENT" } });
  if (!row) return { error: "Connect this provider first." };
  await prisma.$transaction([
    prisma.merchantIntegration.updateMany({ where: { storeId, category: "PAYMENT" }, data: { isDefault: false } }),
    prisma.merchantIntegration.update({ where: { id: row.id }, data: { isDefault: true } }),
  ]);
  revalidatePath(`/dashboard/stores/${storeId}/payments`);
  return { error: null };
}

/** Removes the keys. Not while somebody is paying with them, or while a refund is on its way. */
export async function disconnectIntegrationAction(storeId: string, provider: string): Promise<{ error: string | null }> {
  const who = await allowed(storeId);
  if (who.error !== null) return { error: who.error };
  const [open, refunds] = await Promise.all([
    prisma.payment.count({ where: { storeId, provider, status: { in: ["INITIATED", "PENDING"] }, order: { status: "PENDING_PAYMENT" } } }),
    prisma.refund.count({ where: { storeId, provider, status: "PENDING" } }),
  ]);
  if (open > 0 || refunds > 0) return { error: `${open} payment(s) and ${refunds} refund(s) are still open with this provider. Turn it off now and disconnect it when they are finished.` };
  await prisma.merchantIntegration.updateMany({
    where: { storeId, provider, category: "PAYMENT" },
    data: { isEnabled: false, isDefault: false, credentialsEnc: "", credentialMask: "", webhookSecretEnc: null, webhookToken: null, publicConfig: {}, lastTestStatus: null, lastTestError: null, lastWebhookAt: null },
  });
  await logActivity({ storeId, actorUserId: who.userId, action: "INTEGRATION_DISCONNECTED", entityType: "MerchantIntegration", metadata: { provider } });
  revalidatePath(`/dashboard/stores/${storeId}/payments`);
  return { error: null };
}

const refundSchema = z
  .object({
    amountInPaise: z.number().int().positive("Refund amount must be greater than ₹0."),
    reason: z.string().trim().min(3, "Write a reason of at least 3 letters.").max(300),
    method: z.enum(["GATEWAY", "MANUAL"]),
    manualReference: z.string().trim().max(100).optional(),
    items: z.array(z.object({ orderItemId: z.string().min(1).max(60), quantity: z.number().int().min(1).max(999) })).max(100).optional(),
    key: z.uuid("Please reload the page and try again."),
  })
  .refine((r) => r.method === "GATEWAY" || (r.manualReference?.length ?? 0) >= 3, "Enter the bank or UPI reference of the money you sent back.");

export type RefundInput = z.input<typeof refundSchema>;

/** Says "done" only when the provider said so, or when a bank reference was recorded (AC-PAY-03). */
export async function processOrderRefundAction(storeId: string, orderId: string, input: RefundInput): Promise<{ ok: boolean; status?: "PENDING" | "PROCESSED" | "FAILED"; message: string }> {
  let actorUserId: string;
  try {
    actorUserId = (await requireStorePermission(storeId, "ORDERS_CANCEL_REFUND")).user.id;
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, message: err.message };
    throw err;
  }
  const parsed = refundSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0].message };
  try {
    const refund = await refundOrder({ storeId, orderId, actorUserId, ...parsed.data });
    await logActivity({ storeId, actorUserId, action: "ORDER_REFUND", entityType: "Order", entityId: orderId, metadata: { refundId: refund.refundId, status: refund.status, amountInPaise: parsed.data.amountInPaise } });
    revalidatePath(`/dashboard/stores/${storeId}/orders`, "layout");
    return { ok: refund.status !== "FAILED", status: refund.status, message: refund.message };
  } catch (err) {
    if (err instanceof RefundError) return { ok: false, message: err.message };
    throw err;
  }
}

/** Money the store took itself: cash at the door, or a bank or UPI payment for a manual order. */
export async function recordPaymentAction(storeId: string, orderId: string, reference?: string): Promise<{ ok: boolean; message: string }> {
  let actor: Actor;
  try {
    actor = { type: "STAFF", userId: (await requireStorePermission(storeId, "ORDERS_FULFILL")).user.id };
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, message: err.message };
    throw err;
  }
  const providerPaymentId = z.string().trim().max(100).catch("").parse(reference ?? "") || null;
  try {
    await prisma.$transaction(async (tx) => {
      const order = await lockOrderTx(tx, storeId, orderId);
      if (!["COD", "MANUAL"].includes(order.paymentMethod) || ["CANCELLED", "FAILED", "PENDING_PAYMENT"].includes(order.status)) throw new OrderError("This order has no open payment that you can record.");
      const cash = order.paymentMethod === "COD";
      if (!cash && (providerPaymentId?.length ?? 0) < 3) throw new OrderError("Enter the bank or UPI reference of the payment.");
      const now = new Date();
      const { count } = await tx.payment.updateMany({ where: { orderId, storeId, provider: order.paymentMethod, status: { not: "SUCCESS" } }, data: { status: "SUCCESS", capturedAt: now, verifiedAt: now, providerPaymentId } });
      if (count === 0) throw new OrderError("This payment is recorded already.");
      await tx.order.update({ where: { id: orderId }, data: { paidAt: now } });
      await addOrderEventTx(tx, order, { type: cash ? "COD_COLLECTED" : "PAYMENT_CONFIRMED", message: cash ? "Cash collected." : `Payment recorded, reference ${providerPaymentId}.`, actor });
      await refreshPaymentStatusTx(tx, orderId);
      await tryIssueInvoiceTx(tx, storeId, orderId, actor);
    }, ORDER_TX);
  } catch (err) {
    if (err instanceof OrderError) return { ok: false, message: err.message };
    throw err;
  }
  revalidatePath(`/dashboard/stores/${storeId}/orders`, "layout");
  return { ok: true, message: "Payment recorded." };
}
