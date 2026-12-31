import { prisma } from "@/lib/db";

/**
 * What is thrown away, and when (DATABASE_SCHEMA_AND_ERD §10). Every night, in small portions, so that no
 * table is blocked. Orders, payments, invoices and the record of the Shopit team are never touched here.
 */
const DAY = 86_400_000;
const PORTION = 5_000;
const MAX_PORTIONS = 200;

/** Table names and conditions are written here, never taken from anywhere else. $1 is the day before which rows go. */
const RULES: { table: string; days: number; column: string; and?: string }[] = [
  { table: "AnalyticsEvent", days: 396, column: "createdAt" },
  { table: "ActivityLog", days: 180, column: "createdAt" },
  { table: "WebhookEventLog", days: 90, column: "receivedAt", and: `status <> 'RECEIVED'` },
  // Addresses that refuse mail are not written to again, so these rows stay.
  { table: "NotificationLog", days: 90, column: "createdAt", and: `status NOT IN ('BOUNCED', 'COMPLAINED', 'QUEUED', 'SENDING')` },
  { table: "ProductAlert", days: 30, column: "notifiedAt" },
  { table: "AbandonedCart", days: 60, column: "updatedAt" },
  { table: "OtpChallenge", days: 1, column: "expiresAt" },
  { table: "PasswordResetToken", days: 1, column: "expiresAt" },
  { table: "VerificationToken", days: 1, column: "expires" },
];
/** Details that are only useful while a problem can still be looked into. */
const EMPTY_AFTER = 30;

export async function cleanUpOldData(now = new Date()): Promise<Record<string, number>> {
  const removed: Record<string, number> = {};
  for (const { table, days, column, and } of RULES) {
    const before = new Date(now.getTime() - days * DAY);
    removed[table] = 0;
    for (let i = 0; i < MAX_PORTIONS; i++) {
      const count = await prisma.$executeRawUnsafe(`DELETE FROM "${table}" WHERE ctid = ANY (ARRAY(SELECT ctid FROM "${table}" WHERE "${column}" < $1 ${and ? `AND ${and}` : ""} LIMIT ${PORTION}))`, before);
      removed[table] += count;
      if (count < PORTION) break;
    }
  }
  const month = new Date(now.getTime() - EMPTY_AFTER * DAY);
  await prisma.webhookEventLog.updateMany({ where: { receivedAt: { lt: month }, status: { not: "RECEIVED" }, NOT: { payload: { equals: {} } } }, data: { payload: {} } });
  await prisma.notificationLog.updateMany({ where: { createdAt: { lt: month }, status: { notIn: ["QUEUED", "SENDING"] }, NOT: { payload: { equals: {} } } }, data: { payload: {}, secretEnc: null } });
  return removed;
}
