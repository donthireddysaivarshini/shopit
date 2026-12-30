import { prisma } from "@/lib/db";
import { checkPayment, loadGateway, settlePayment } from "@/lib/payments/attempts";
import { applyRefundResult, checkRefund } from "@/lib/payments/refunds";
import type { VerifiedWebhookEvent } from "@/lib/payments/types";
import { getQueue, isWorkerAlive, SHOPIT_QUEUES } from "@/lib/queues";

/**
 * Webhooks are saved first and worked on later (PAYMENT_AND_ORDER_WORKFLOWS §8). Only ids, state and
 * amount are kept, no personal or card data (PO-PAY-03).
 */
export type StoredEvent = Omit<VerifiedWebhookEvent, "raw" | "eventId" | "eventType">;

/** Returns null when the same event was saved before. */
export async function saveWebhookEvent(storeId: string, provider: string, event: VerifiedWebhookEvent): Promise<string | null> {
  const { raw, eventId, eventType, ...stored } = event;
  void raw;
  const { count } = await prisma.webhookEventLog.createMany({
    data: { storeId, provider: provider.toLowerCase(), eventId: eventId.slice(0, 200), eventType: eventType.slice(0, 100), status: "RECEIVED", payload: JSON.parse(JSON.stringify(stored)) },
    skipDuplicates: true,
  });
  if (count === 0) return null;
  return (await prisma.webhookEventLog.findUniqueOrThrow({ where: { provider_storeId_eventId: { provider: provider.toLowerCase(), storeId, eventId: eventId.slice(0, 200) } }, select: { id: true } })).id;
}

/**
 * Hands the event to the worker. When no worker is alive, or Redis is missing or silent, it is worked
 * on at once: a paid order must not wait for a restart. Safe to do twice.
 */
export async function processWebhookSoon(logId: string): Promise<void> {
  const hand = async () => {
    const queue = getQueue<{ logId: string }>(SHOPIT_QUEUES.PAYMENTS);
    if (!queue || !(await isWorkerAlive())) return false;
    await queue.add("webhook.process", { logId }, { jobId: `webhook-${logId}` });
    return true;
  };
  const queued = await Promise.race([hand().catch(() => false), new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 2_000).unref?.())]);
  if (!queued) await processWebhookEvent(logId);
}

export type WebhookResult = "PROCESSED" | "IGNORED" | "RETRY" | "NOT_FOUND";

/** The provider is asked for the real state; the event only says where to look (PO-REC-01). Safe to repeat. */
export async function processWebhookEvent(logId: string): Promise<WebhookResult> {
  const log = await prisma.webhookEventLog.findUnique({ where: { id: logId } });
  if (!log || log.status !== "RECEIVED") return "NOT_FOUND";
  const finish = async (status: "PROCESSED" | "IGNORED", errorMessage: string | null = null) => {
    await prisma.webhookEventLog.update({ where: { id: logId }, data: { status, errorMessage, processedAt: new Date() } });
    return status;
  };
  const event = log.payload as unknown as StoredEvent;
  const { storeId } = log;
  const provider = log.provider.toUpperCase();

  if (event.refund) {
    const refund = await prisma.refund.findFirst({
      where: { storeId, provider, OR: [{ providerRefundId: event.refund.providerRefundId }, ...(event.refund.idempotencyKey ? [{ idempotencyKey: event.refund.idempotencyKey }] : [])] },
    });
    if (!refund) return finish("IGNORED", "No refund of this store. It may have been made in the provider's own dashboard.");
    if (provider === "MOCK") await applyRefundResult(refund.id, { providerRefundId: event.refund.providerRefundId, status: event.refund.status });
    else if (!(await checkRefund(refund.id))) return retry(log.id, log.receivedAt);
    return finish("PROCESSED");
  }

  const ids = [...(event.merchantTransactionId ? [{ merchantTransactionId: event.merchantTransactionId }] : []), ...(event.providerOrderId ? [{ providerOrderId: event.providerOrderId }] : [])];
  // Always inside this store: an event of one store can never touch a payment of another.
  const payment = ids.length > 0 ? await prisma.payment.findFirst({ where: { storeId, provider, purpose: "STOREFRONT_ORDER", OR: ids } }) : null;
  if (!payment) return finish("IGNORED", "No payment of this store.");

  let outcome = provider === "MOCK" ? null : await checkPayment(payment.id, "WEBHOOK");
  // A signed Razorpay message is proof enough when Razorpay cannot be asked; the simulator has nothing else.
  if (outcome === null && (provider === "RAZORPAY" || provider === "MOCK") && (await loadGateway(storeId, provider))) {
    outcome = await settlePayment(payment, { status: event.status, amountInPaise: event.amountInPaise, currency: event.currency, providerPaymentId: event.providerPaymentId, method: event.method }, "WEBHOOK");
  }
  if (outcome === null) return retry(log.id, log.receivedAt);
  return finish("PROCESSED", outcome === "MISMATCH" ? "Amount or currency differs from the order." : null);
}

/** The provider did not answer. The event stays "received" and the sweep takes it again, for a day. */
async function retry(logId: string, receivedAt: Date): Promise<WebhookResult> {
  if (Date.now() - receivedAt.getTime() < 24 * 3_600_000) return "RETRY";
  await prisma.webhookEventLog.update({ where: { id: logId }, data: { status: "FAILED", errorMessage: "The provider could not be asked for a day.", processedAt: new Date() } });
  return "IGNORED";
}

/** Every 5 minutes: events whose job was lost or whose provider did not answer. */
export async function sweepWebhookEvents(now = new Date()): Promise<number> {
  const waiting = await prisma.webhookEventLog.findMany({
    where: { status: "RECEIVED", provider: { in: ["razorpay", "phonepe", "mock"] }, receivedAt: { lt: new Date(now.getTime() - 2 * 60_000) } }, orderBy: { receivedAt: "asc" }, take: 200, select: { id: true },
  });
  for (const { id } of waiting) await processWebhookEvent(id).catch((err) => console.error(`[payments] webhook ${id}:`, err instanceof Error ? err.message : "unknown error"));
  return waiting.length;
}
