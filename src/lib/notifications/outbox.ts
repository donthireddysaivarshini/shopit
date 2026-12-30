import type { Prisma } from "@/generated/prisma/client";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { prisma } from "@/lib/db";
import { getPlatformEmailProvider } from "@/lib/email/provider";
import { renderPlatformEmail, type PlatformEmail } from "@/lib/email/templates";
import { isStoreEmail } from "@/lib/notifications/events";
import { getQueue, SHOPIT_QUEUES, type NotificationJobData } from "@/lib/queues";

/**
 * Email outbox (SHIPPING_AND_NOTIFICATION §13). The row in NotificationLog is the message: it is
 * written with the change that caused it, a job carries only its id, and a sweep finds rows whose
 * job was lost. So an email is neither lost nor sent twice when Redis or the worker is down.
 */
const RETRY_DELAYS_MS = [60_000, 5 * 60_000, 30 * 60_000];
const MAX_ATTEMPTS = RETRY_DELAYS_MS.length + 1;
const LOST_JOB_MS = 2 * 60_000;
const STUCK_SENDING_MS = 10 * 60_000;

type Db = Prisma.TransactionClient | typeof prisma;

const secretContext = (dedupeKey: string) => `notification:${dedupeKey}`;

export type QueueEmailInput = PlatformEmail & {
  to: string;
  /** Unique per intended message: event and record id. The same key never sends twice. */
  dedupeKey: string;
  storeId?: string;
  notAfter?: Date;
};

/** Writes the message. Call inside the transaction of the change, then deliverSoon() after it. */
export async function queueEmail(db: Db, input: QueueEmailInput): Promise<string | null> {
  const created = await db.notificationLog.createMany({
    data: {
      storeId: input.storeId ?? null,
      eventType: input.type,
      channel: "EMAIL",
      audience: "MERCHANT",
      recipient: input.to,
      status: "QUEUED",
      provider: "PLATFORM",
      dedupeKey: input.dedupeKey,
      payload: input.vars,
      secretEnc: input.secrets ? encryptSecret(JSON.stringify(input.secrets), secretContext(input.dedupeKey)) : null,
      attempts: 0,
      notAfter: input.notAfter ?? null,
    },
    skipDuplicates: true,
  });
  if (created.count === 0) return null;
  const row = await db.notificationLog.findUniqueOrThrow({ where: { dedupeKey: input.dedupeKey }, select: { id: true } });
  return row.id;
}

/** Hands the message to the worker. Without Redis (local development, tests) it is sent at once. */
export async function deliverSoon(logId: string | null): Promise<void> {
  if (!logId) return;
  const queue = getQueue<NotificationJobData>(SHOPIT_QUEUES.NOTIFICATIONS);
  if (!queue) {
    await deliverNotification(logId);
    return;
  }
  // Never let a slow or missing Redis block or fail the merchant's request: the sweep will find it.
  await Promise.race([
    queue.add("notification.send", { logId }, { jobId: `notify-${logId}-0` }).catch(() => undefined),
    new Promise((resolve) => setTimeout(resolve, 2_000).unref?.()),
  ]);
}

export type DeliveryResult = "SENT" | "FAILED" | "SKIPPED" | "RETRY" | "NOT_CLAIMED";

export async function deliverNotification(logId: string, now = new Date()): Promise<DeliveryResult> {
  const claimed = await prisma.notificationLog.updateMany({
    where: { id: logId, status: "QUEUED", OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }] },
    data: { status: "SENDING", attempts: { increment: 1 } },
  });
  if (claimed.count === 0) return "NOT_CLAIMED";
  const row = await prisma.notificationLog.findUniqueOrThrow({ where: { id: logId } });

  const finish = (data: Prisma.NotificationLogUpdateInput) =>
    prisma.notificationLog.update({ where: { id: logId }, data: { ...data, secretEnc: null, nextAttemptAt: null } });

  if (row.notAfter && row.notAfter <= now) {
    await finish({ status: "SKIPPED", errorMessage: "Too late to be useful." });
    return "SKIPPED";
  }

  const provider = getPlatformEmailProvider();
  let result: Awaited<ReturnType<typeof provider.send>>;
  try {
    if (isStoreEmail(row.eventType)) {
      const { renderStoreEmail } = await import("@/lib/notifications/render");
      const email = await renderStoreEmail(row);
      if ("skip" in email) {
        await finish({ status: "SKIPPED", errorMessage: email.skip });
        return "SKIPPED";
      }
      result = await provider.send({ to: row.recipient, ...email, idempotencyKey: row.id });
    } else {
    const secrets = row.secretEnc
      ? (JSON.parse(decryptSecret(row.secretEnc, secretContext(row.dedupeKey ?? ""))) as Record<string, string>)
      : {};
    const message = renderPlatformEmail(row.eventType, { ...(row.payload as Record<string, string> | null), ...secrets });
    result = await provider.send({ to: row.recipient, ...message, idempotencyKey: row.id });
    }
  } catch (err) {
    result = { ok: false, provider: provider.name, error: err instanceof Error ? err.name : "Error", retryable: false };
  }

  if (result.ok) {
    await finish({ status: "SENT", sentAt: new Date(), provider: result.provider, providerMessageId: result.messageId, errorMessage: null });
    return "SENT";
  }
  if (result.retryable && row.attempts < MAX_ATTEMPTS) {
    await prisma.notificationLog.update({
      where: { id: logId },
      data: {
        status: "QUEUED",
        provider: result.provider,
        errorMessage: result.error,
        nextAttemptAt: new Date(now.getTime() + RETRY_DELAYS_MS[row.attempts - 1]),
      },
    });
    return "RETRY";
  }
  await finish({ status: "FAILED", provider: result.provider, errorMessage: result.error });
  return "FAILED";
}

/** Runs every 2 minutes: due retries, messages whose job was lost, and messages stuck in sending. */
export async function sweepNotifications(now = new Date()): Promise<{ processed: number }> {
  // A crash between "accepted by the provider" and "saved" may send one duplicate; a missing
  // email would be worse. Only one such second try is made.
  const stuckBefore = new Date(now.getTime() - STUCK_SENDING_MS);
  await prisma.notificationLog.updateMany({
    where: { status: "SENDING", updatedAt: { lt: stuckBefore }, attempts: { gte: 2 } },
    data: { status: "FAILED", errorMessage: "Interrupted while sending.", secretEnc: null },
  });
  await prisma.notificationLog.updateMany({
    where: { status: "SENDING", updatedAt: { lt: stuckBefore } },
    data: { status: "QUEUED", nextAttemptAt: null },
  });

  const due = await prisma.notificationLog.findMany({
    where: {
      status: "QUEUED",
      OR: [
        { nextAttemptAt: { lte: now } },
        { nextAttemptAt: null, updatedAt: { lt: new Date(now.getTime() - LOST_JOB_MS) } },
        { notAfter: { lte: now } },
      ],
    },
    orderBy: { createdAt: "asc" },
    take: 100,
    select: { id: true },
  });
  for (const { id } of due) await deliverNotification(id, now);
  return { processed: due.length };
}
