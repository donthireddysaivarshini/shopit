"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { requireStorePermission } from "@/lib/dal";
import { dispatchStoreNotification, type NotificationEventType } from "@/lib/notifications/channels";

export async function updateNotificationSettingAction(
  storeId: string,
  eventType: NotificationEventType,
  channels: { emailEnabled: boolean; smsEnabled: boolean; whatsappEnabled: boolean }
): Promise<{ ok: boolean }> {
  await requireStorePermission(storeId, "THEME_WRITE");
  await prisma.notificationSetting.upsert({
    where: { storeId_eventType: { storeId, eventType } },
    create: { storeId, eventType, ...channels },
    update: channels,
  });
  revalidatePath(`/dashboard/stores/${storeId}/notifications`);
  return { ok: true };
}

export async function sendTestNotificationAction(
  storeId: string,
  eventType: NotificationEventType,
  email: string
): Promise<{ ok: boolean; sentCount: number }> {
  await requireStorePermission(storeId, "THEME_WRITE");
  const res = await dispatchStoreNotification({
    storeId,
    eventType,
    email: email.trim(),
    vars: {
      orderNumber: "SO-TEST-001",
      customerName: "Test Shopper",
      total: "₹499.00",
      trackingNumber: "AWB123456",
    },
  });
  revalidatePath(`/dashboard/stores/${storeId}/notifications`);
  return { ok: true, sentCount: res.sentCount };
}
