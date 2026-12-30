import type { Prisma } from "@/generated/prisma/client";
import { emailsOf, storeEmail, type StoreEmailType } from "@/lib/notifications/events";
import { deliverSoon } from "@/lib/notifications/outbox";
import { readNotificationSettings } from "@/lib/store-settings";

type Tx = Prisma.TransactionClient;

/** Writes one email of a store. The same key twice is one email. Call inside the transaction of the change. */
export async function queueStoreEmailTx(tx: Tx, input: { storeId: string; type: StoreEmailType; key: string; to: string; orderId?: string; payload?: Prisma.InputJsonValue }): Promise<void> {
  const { audience, delayMinutes } = storeEmail(input.type);
  const { count } = await tx.notificationLog.createMany({
    data: {
      storeId: input.storeId, orderId: input.orderId ?? null, eventType: input.type, channel: "EMAIL", audience, recipient: input.to, status: "QUEUED", provider: "PLATFORM", attempts: 0,
      dedupeKey: `${input.type}:${input.key}`, payload: input.payload ?? {}, nextAttemptAt: delayMinutes ? new Date(Date.now() + delayMinutes * 60_000) : null,
    },
    skipDuplicates: true,
  });
  if (count === 0 || delayMinutes || process.env.NODE_ENV === "test") return;
  const { id } = await tx.notificationLog.findUniqueOrThrow({ where: { dedupeKey: `${input.type}:${input.key}` }, select: { id: true } });
  // Just after the commit. When the change is rolled back there is no row, and when this is lost the sweep finds it.
  setTimeout(() => void deliverSoon(id).catch(() => undefined), 1_500).unref?.();
}

export async function merchantAddressTx(tx: Tx, storeId: string): Promise<string | null> {
  const store = await tx.store.findUnique({ where: { id: storeId }, select: { settings: true, owner: { select: { email: true } } } });
  return store ? readNotificationSettings(store.settings).alertEmail || store.owner.email : null;
}

/** Called by the order service for every step, in the same transaction (§13.1, AC-NOT-01). */
export async function queueOrderEmailsTx(tx: Tx, order: { id: string; storeId: string }, event: Parameters<typeof emailsOf>[0]): Promise<void> {
  const emails = emailsOf(event);
  if (emails.length === 0) return;
  const { customerEmail } = await tx.order.findUniqueOrThrow({ where: { id: order.id }, select: { customerEmail: true } });
  for (const { type, ref } of emails) {
    const to = storeEmail(type).audience === "CUSTOMER" ? customerEmail : await merchantAddressTx(tx, order.storeId);
    if (to) await queueStoreEmailTx(tx, { storeId: order.storeId, orderId: order.id, type, key: ref === "ORDER" ? order.id : ref, to, payload: { ref } });
  }
}
