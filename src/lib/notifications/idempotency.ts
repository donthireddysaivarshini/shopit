import { createHash } from "node:crypto";

export function buildNotificationIdempotencyKey(input: {
  storeId: string;
  eventType: string;
  entityId: string;
  channel: "EMAIL" | "SMS" | "WHATSAPP";
  recipient: string;
}): string {
  const normalized = [
    input.storeId.trim(),
    input.eventType.trim().toUpperCase(),
    input.entityId.trim(),
    input.channel,
    input.recipient.trim().toLowerCase(),
  ].join("|");
  return createHash("sha256").update(normalized).digest("hex");
}

/**
 * Ensures AC-NOT-01: each event sends at most one notification per recipient/channel,
 * and marketing messages always honor unsubscribe flags while transactional notices proceed.
 */
export function shouldSendNotification(input: {
  isMarketing: boolean;
  unsubscribed: boolean;
  alreadySent: boolean;
}): { send: boolean; reason?: "ALREADY_SENT" | "UNSUBSCRIBED" } {
  if (input.alreadySent) {
    return { send: false, reason: "ALREADY_SENT" };
  }
  if (input.isMarketing && input.unsubscribed) {
    return { send: false, reason: "UNSUBSCRIBED" };
  }
  return { send: true };
}
