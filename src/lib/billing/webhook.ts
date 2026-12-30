import { z } from "zod";
import { applyBillingEvent, type BillingEvent } from "@/lib/billing/subscriptions";
import { prisma } from "@/lib/db";

/**
 * Messages of Shopit's own Razorpay account. Saved first, once per event id; then worked on. Only ids,
 * dates and amounts are kept.
 */
export const BILLING_PROVIDER = "razorpay-billing";
const PLATFORM = "PLATFORM";

const seconds = z.number().int().positive().nullish();
const schema = z.object({
  event: z.string().min(1).max(100),
  created_at: seconds,
  payload: z.object({
    subscription: z.object({ entity: z.object({ id: z.string().min(1).max(100), current_start: seconds, current_end: seconds }) }).optional(),
    payment: z.object({ entity: z.object({ id: z.string().min(1).max(100), amount: z.number().int().nonnegative(), currency: z.string().max(10), status: z.string().max(30) }) }).optional(),
  }),
});
const date = (s: number | null | undefined) => (s ? new Date(s * 1000) : null);

/** Null: the text is not a message of Razorpay. */
export function readBillingEvent(body: unknown, now = new Date()): (BillingEvent & { paid: boolean }) | { type: string; providerSubscriptionId: null } | null {
  const parsed = schema.safeParse(body);
  if (!parsed.success) return null;
  const { event: type, created_at, payload } = parsed.data;
  const subscription = payload.subscription?.entity;
  if (!subscription) return { type, providerSubscriptionId: null };
  const payment = payload.payment?.entity;
  const paid = payment?.status === "captured";
  return {
    type, providerSubscriptionId: subscription.id, at: date(created_at) ?? now, paid,
    charge: payment && paid ? { paymentId: payment.id, amountInPaise: payment.amount, currency: payment.currency, periodStart: date(subscription.current_start), periodEnd: date(subscription.current_end) } : null,
  };
}

/** Returns false when the same event was saved before. */
export async function receiveBillingEvent(eventId: string, body: unknown): Promise<"NEW" | "KNOWN" | "UNREADABLE"> {
  const event = readBillingEvent(body);
  if (!event) return "UNREADABLE";
  const key = { provider: BILLING_PROVIDER, storeId: PLATFORM, eventId: eventId.slice(0, 200) };
  const { count } = await prisma.webhookEventLog.createMany({
    data: { ...key, eventType: event.type, status: event.providerSubscriptionId ? "RECEIVED" : "IGNORED", payload: JSON.parse(JSON.stringify(event)) },
    skipDuplicates: true,
  });
  if (count === 0) return "KNOWN";
  const { id } = await prisma.webhookEventLog.findUniqueOrThrow({ where: { provider_storeId_eventId: key }, select: { id: true } });
  // A database problem here leaves the event "received"; the sweep takes it again.
  await workOnBillingEvent(id).catch((err) => console.error(`[billing] event ${id}:`, err instanceof Error ? err.message : "unknown error"));
  return "NEW";
}

export async function workOnBillingEvent(logId: string): Promise<void> {
  const log = await prisma.webhookEventLog.findUnique({ where: { id: logId } });
  if (!log || log.provider !== BILLING_PROVIDER || log.status !== "RECEIVED") return;
  const saved = log.payload as unknown as { type: string; providerSubscriptionId: string; at: string; charge: (Omit<NonNullable<BillingEvent["charge"]>, "periodStart" | "periodEnd"> & { periodStart: string | null; periodEnd: string | null }) | null };
  const back = (text: string | null) => (text ? new Date(text) : null);
  const result = await applyBillingEvent({ ...saved, at: new Date(saved.at), charge: saved.charge && { ...saved.charge, periodStart: back(saved.charge.periodStart), periodEnd: back(saved.charge.periodEnd) } });
  await prisma.webhookEventLog.update({ where: { id: logId }, data: { status: result.status, errorMessage: result.note ?? null, processedAt: new Date() } });
}

export async function sweepBillingEvents(now = new Date()): Promise<number> {
  const waiting = await prisma.webhookEventLog.findMany({ where: { provider: BILLING_PROVIDER, status: "RECEIVED", receivedAt: { lt: new Date(now.getTime() - 60_000) } }, orderBy: { receivedAt: "asc" }, take: 200, select: { id: true } });
  for (const { id } of waiting) await workOnBillingEvent(id).catch((err) => console.error(`[billing] event ${id}:`, err instanceof Error ? err.message : "unknown error"));
  return waiting.length;
}
