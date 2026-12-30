"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { logActivity } from "@/lib/audit";
import { allowAttempt, TOO_MANY } from "@/lib/client-limit";
import { ForbiddenError, requireStorePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { isStoreEmail, storeEmail, unknownVariables, type StoreEmailType } from "@/lib/notifications/events";
import { deliverSoon } from "@/lib/notifications/outbox";
import { renderSample } from "@/lib/notifications/render";
import type { StorePermission } from "@/lib/rbac";

export type NotificationResult = { error: string | null; message?: string };
type Work = (user: { id: string; email?: string | null }) => Promise<{ message?: string } | void>;
class Refused extends Error {}

async function guarded(storeId: string, permission: StorePermission, work: Work): Promise<NotificationResult> {
  try {
    const { user } = await requireStorePermission(storeId, permission);
    const result = await work(user);
    revalidatePath(`/dashboard/stores/${storeId}/notifications`);
    return { error: null, ...result };
  } catch (err) {
    if (err instanceof ForbiddenError || err instanceof Refused) return { error: err.message };
    if (err instanceof z.ZodError) return { error: err.issues[0].message };
    throw err;
  }
}
const known = (type: string): StoreEmailType => {
  if (!isStoreEmail(type)) throw new Refused("This email does not exist.");
  return type;
};
const textSchema = z.object({ subject: z.string().trim().min(3, "Write a subject.").max(150, "The subject can have at most 150 letters."), body: z.string().trim().min(3, "Write a text.").max(5000, "The text can have at most 5000 letters.") }).superRefine((t, ctx) => {
  const unknown = unknownVariables(`${t.subject} ${t.body}`);
  if (unknown.length > 0) ctx.addIssue({ code: "custom", message: `Unknown placeholder: ${unknown.map((u) => `{{${u}}}`).join(", ")}. Use one from the list.` });
});

export async function updateNotificationSettingAction(storeId: string, eventType: string, enabled: boolean): Promise<NotificationResult> {
  return guarded(storeId, "SETTINGS_WRITE", async () => {
    const type = known(eventType);
    if (!storeEmail(type).optional) throw new Refused("This email cannot be switched off.");
    const emailEnabled = enabled === true;
    await prisma.notificationSetting.upsert({ where: { storeId_eventType: { storeId, eventType: type } }, create: { storeId, eventType: type, emailEnabled }, update: { emailEnabled } });
  });
}

export async function updateSenderAction(storeId: string, input: { senderName: string; replyTo: string; alertEmail: string }): Promise<NotificationResult> {
  return guarded(storeId, "SETTINGS_WRITE", async (user) => {
    const mail = (label: string) => z.string().trim().toLowerCase().refine((v) => v === "" || z.email().safeParse(v).success, `Enter a valid ${label}.`);
    const notifications = z.object({ senderName: z.string().trim().max(60, "The name can have at most 60 letters."), replyTo: mail("address for answers"), alertEmail: mail("address for your alerts") }).parse(input);
    await prisma.$transaction(async (tx) => {
      const [row] = await tx.$queryRaw<{ settings: unknown }[]>`SELECT settings FROM "Store" WHERE id = ${storeId} FOR UPDATE`;
      await tx.store.update({ where: { id: storeId }, data: { settings: { ...(row.settings as object), notifications } } });
    });
    await logActivity({ storeId, actorUserId: user.id, action: "NOTIFICATION_SENDER_UPDATED", entityType: "Store", entityId: storeId });
    return { message: "Saved." };
  });
}

export async function saveNotificationTemplateAction(storeId: string, eventType: string, input: { subject: string; body: string }): Promise<NotificationResult> {
  return guarded(storeId, "SETTINGS_WRITE", async (user) => {
    const type = known(eventType);
    if (storeEmail(type).audience !== "CUSTOMER") throw new Refused("Only the texts for customers can be changed.");
    const texts = textSchema.parse(input);
    await prisma.notificationTemplate.upsert({ where: { storeId_eventType_channel: { storeId, eventType: type, channel: "EMAIL" } }, create: { storeId, eventType: type, channel: "EMAIL", ...texts }, update: texts });
    await logActivity({ storeId, actorUserId: user.id, action: "EMAIL_TEXT_SAVED", entityType: "NotificationTemplate", metadata: { eventType: type } });
    return { message: "Saved." };
  });
}

export async function resetNotificationTemplateAction(storeId: string, eventType: string): Promise<NotificationResult> {
  return guarded(storeId, "SETTINGS_WRITE", async () => {
    await prisma.notificationTemplate.deleteMany({ where: { storeId, eventType: known(eventType), channel: "EMAIL" } });
    return { message: "The first text is back." };
  });
}

export async function previewNotificationAction(storeId: string, eventType: string, input: { subject: string; body: string }): Promise<NotificationResult & { subject?: string; html?: string }> {
  let shown = {};
  const result = await guarded(storeId, "SETTINGS_WRITE", async () => {
    const { subject, html } = await renderSample(storeId, known(eventType), textSchema.parse(input));
    shown = { subject, html };
  });
  return { ...result, ...shown };
}

/** Only to the person who asks, so nobody can send mail to strangers with it. */
export async function sendTestNotificationAction(storeId: string, eventType: string): Promise<NotificationResult> {
  return guarded(storeId, "SETTINGS_WRITE", async (user) => {
    const type = known(eventType);
    const { email } = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { email: true } });
    if (!email) throw new Refused("Your account has no email address.");
    if (!(await allowAttempt("test-email", null, { key: user.id, limit: 10, windowSeconds: 3600 }))) throw new Refused(TOO_MANY);
    const { id } = await prisma.notificationLog.create({ data: { storeId, eventType: type, channel: "EMAIL", audience: "MERCHANT", recipient: email, status: "QUEUED", provider: "PLATFORM", attempts: 0, payload: { test: true } } });
    await deliverSoon(id);
    const { status, errorMessage } = await prisma.notificationLog.findUniqueOrThrow({ where: { id } });
    if (status === "FAILED") throw new Refused(`The email was not sent: ${errorMessage}`);
    return { message: `Test email to ${email}: ${status === "SENT" ? "sent" : "on its way, see the list below"}.` };
  });
}

/** The same email again, with the facts of today. */
export async function resendNotificationAction(storeId: string, logId: string): Promise<NotificationResult> {
  return guarded(storeId, "ORDERS_FULFILL", async (user) => {
    const old = await prisma.notificationLog.findFirst({ where: { id: logId, storeId } });
    if (!old || !isStoreEmail(old.eventType)) throw new Refused("This email cannot be sent again.");
    if (!(await allowAttempt("resend-email", null, { key: logId, limit: 3, windowSeconds: 3600 }))) throw new Refused(TOO_MANY);
    const { id } = await prisma.notificationLog.create({ data: { storeId, orderId: old.orderId, eventType: old.eventType, channel: "EMAIL", audience: old.audience, recipient: old.recipient, status: "QUEUED", provider: "PLATFORM", attempts: 0, payload: old.payload ?? {}, dedupeKey: `again:${old.id}:${Date.now()}` } });
    await logActivity({ storeId, actorUserId: user.id, action: "EMAIL_SENT_AGAIN", entityType: "NotificationLog", entityId: id });
    await deliverSoon(id);
    return { message: "Sent again. The list shows the result." };
  });
}
