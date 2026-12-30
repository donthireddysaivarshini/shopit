import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/db";
import { refreshPaymentStatusTx } from "@/lib/orders/payment-status";
import { reportRefusedKeys, reportSurplusPayment } from "@/lib/payments/health";
import { GatewayAuthError } from "@/lib/payments/http";
import { buildPaymentAdapter, getDecryptedPaymentIntegration } from "@/lib/payments/integrations";
import { applyPaymentResult, type PaymentOutcome } from "@/lib/payments/service";
import type { GatewayStatusResult, PaymentProviderKey } from "@/lib/payments/types";
import { getWebhookOrigin } from "@/lib/request-origin";

/** At most 40 signs, letters, digits and "_": Razorpay and PhonePe both accept it (§4.4). */
export const newAttemptId = () => `mt_${randomBytes(14).toString("hex")}`;
export const ONLINE_PROVIDERS = ["RAZORPAY", "PHONEPE", "MOCK"] as const;
export const isOnline = (method: string) => (ONLINE_PROVIDERS as readonly string[]).includes(method);
const RETRY_WINDOW_MS = 15 * 60_000;

export async function loadGateway(storeId: string, provider: string) {
  if (!isOnline(provider) || (provider === "MOCK" && process.env.NODE_ENV === "production")) return null;
  const found = await getDecryptedPaymentIntegration(storeId, provider as PaymentProviderKey);
  return found && { ...found, adapter: buildPaymentAdapter(provider as PaymentProviderKey, found.credentials, found.row.isTestMode) };
}

export type StartedPayment =
  /** The shopper goes to this address (PhonePe). */
  | { kind: "REDIRECT"; url: string }
  /** The shopper pays in a window on the order page (Razorpay). */
  | { kind: "WINDOW" }
  | { kind: "NOT_STARTED" };

/** Opens the payment at the provider. Never inside a transaction; a silent provider must not lose the order (B-13). */
export async function startPaymentAttempt(input: { storeId: string; orderId: string; paymentId: string; orderPageUrl: string; returnUrl: string }): Promise<StartedPayment> {
  const { storeId, orderId, paymentId } = input;
  const payment = await prisma.payment.findFirst({ where: { id: paymentId, orderId, storeId }, include: { order: true } });
  if (!payment?.order || !payment.provider) return { kind: "NOT_STARTED" };
  try {
    const gateway = await loadGateway(storeId, payment.provider);
    if (!gateway?.row.isEnabled) return { kind: "NOT_STARTED" };
    const hold = await prisma.stockReservation.aggregate({ _max: { expiresAt: true }, where: { orderId, storeId, status: "ACTIVE" } });
    const created = await gateway.adapter.createOrder({
      storeId, orderId, merchantTransactionId: payment.merchantTransactionId, amountInPaise: payment.amountInPaise,
      customerName: payment.order.customerName, customerEmail: payment.order.customerEmail, customerPhone: payment.order.customerPhone,
      redirectUrl: payment.provider === "PHONEPE" ? input.returnUrl : input.orderPageUrl,
      callbackUrl: `${getWebhookOrigin()}/api/webhooks/payments/${payment.provider.toLowerCase()}/${gateway.row.webhookToken ?? storeId}`,
      expiresInSeconds: hold._max.expiresAt ? (hold._max.expiresAt.getTime() - Date.now()) / 1000 : undefined,
    });
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT 1 FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
      // Only while it is untouched: a fast webhook may have finished the payment already.
      await tx.payment.updateMany({ where: { id: paymentId, providerOrderId: null }, data: { providerOrderId: created.providerOrderId } });
      await tx.payment.updateMany({ where: { id: paymentId, status: "INITIATED" }, data: { status: "PENDING" } });
      await refreshPaymentStatusTx(tx, orderId);
    });
    return payment.provider === "RAZORPAY" ? { kind: "WINDOW" } : { kind: "REDIRECT", url: created.redirectUrl };
  } catch (err) {
    console.error(`[payments] start failed for payment ${paymentId}:`, err instanceof Error ? err.message : "unknown error");
    if (err instanceof GatewayAuthError) await reportRefusedKeys(storeId, payment.provider);
    return { kind: "NOT_STARTED" };
  }
}

/** Saves what the provider said and tells the merchant when money has to go back. */
export async function settlePayment(payment: { id: string; storeId: string | null; orderId: string | null }, result: GatewayStatusResult, source: "BROWSER" | "WEBHOOK" | "CHECK"): Promise<PaymentOutcome> {
  const outcome = await applyPaymentResult(payment.id, result, source);
  if (outcome === "SURPLUS" && payment.storeId && payment.orderId) await reportSurplusPayment(payment.storeId, payment.orderId, payment.id);
  return outcome;
}

/** Asks the provider about one attempt. Null: it could not be asked, which means neither paid nor failed (PO-PAY-01). */
export async function checkPayment(paymentId: string, source: "BROWSER" | "WEBHOOK" | "CHECK"): Promise<PaymentOutcome | null> {
  const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!payment?.storeId || !payment.provider || !payment.providerOrderId) return null;
  try {
    const gateway = await loadGateway(payment.storeId, payment.provider);
    if (!gateway) return null;
    return await settlePayment(payment, await gateway.adapter.fetchStatus({ merchantTransactionId: payment.merchantTransactionId, providerOrderId: payment.providerOrderId }), source);
  } catch (err) {
    console.error(`[payments] check failed for payment ${paymentId}:`, err instanceof Error ? err.message : "unknown error");
    if (err instanceof GatewayAuthError) await reportRefusedKeys(payment.storeId, payment.provider);
    return null;
  }
}

/**
 * Another try on the same order, only while its stock is held (AC-PAY-06). When less than 15 minutes
 * are left, the hold is made longer once.
 */
export async function createRetry(storeId: string, orderId: string, provider: string): Promise<{ paymentId: string } | { error: "PAID" | "EXPIRED" }> {
  return prisma.$transaction(async (tx) => {
    const [order] = await tx.$queryRaw<{ status: string; totalInPaise: number }[]>`SELECT status::text, "totalInPaise" FROM "Order" WHERE id = ${orderId} AND "storeId" = ${storeId} FOR UPDATE`;
    if (!order || order.status === "FAILED" || order.status === "CANCELLED") return { error: "EXPIRED" };
    if (order.status !== "PENDING_PAYMENT") return { error: "PAID" };
    const now = new Date();
    const holds = await tx.stockReservation.findMany({ where: { orderId, storeId } });
    if (holds.length === 0 || holds.some((h) => h.status !== "ACTIVE" || h.expiresAt <= now)) return { error: "EXPIRED" };
    const until = new Date(now.getTime() + RETRY_WINDOW_MS);
    if (holds.some((h) => h.expiresAt < until) && (await tx.orderEvent.count({ where: { orderId, type: "HOLD_EXTENDED" } })) === 0) {
      await tx.stockReservation.updateMany({ where: { orderId, status: "ACTIVE" }, data: { expiresAt: until } });
      await tx.orderEvent.create({ data: { orderId, storeId, type: "HOLD_EXTENDED", message: "The shopper tries to pay again; the items are held a little longer." } });
    }
    const payment = await tx.payment.create({
      data: { storeId, orderId, purpose: "STOREFRONT_ORDER", provider, status: "INITIATED", amountInPaise: order.totalInPaise, merchantTransactionId: newAttemptId() },
    });
    await tx.order.update({ where: { id: orderId }, data: { paymentMethod: provider } });
    await refreshPaymentStatusTx(tx, orderId);
    return { paymentId: payment.id };
  });
}
