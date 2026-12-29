import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { dispatchStoreNotification } from "@/lib/notifications/channels";

describe("Phase 16 Notification Dispatch & Unsubscribe Guard (Integration)", () => {
  const suffix = `p16_${Date.now()}`;
  let userId: string;
  let storeId: string;

  beforeAll(async () => {
    const template = await prisma.template.findUniqueOrThrow({ where: { key: "minimal" } });
    const user = await prisma.user.create({
      data: { email: `${suffix}@test.local`, name: "P16 Owner", passwordHash: "x" },
    });
    userId = user.id;

    const store = await prisma.store.create({
      data: {
        ownerId: userId,
        name: `P16 Store ${suffix}`,
        subdomain: suffix,
        templateId: template.id,
        theme: template.defaultTheme as object,
        status: "ACTIVE",
      },
    });
    storeId = store.id;

    await prisma.notificationSetting.create({
      data: { storeId, eventType: "ORDER_CONFIRMED", emailEnabled: true, smsEnabled: true, whatsappEnabled: false },
    });
    await prisma.newsletterSubscriber.create({
      data: { storeId, email: "unsub@test.local", unsubscribedAt: new Date() },
    });
  });

  afterAll(async () => {
    if (storeId) {
      await prisma.notificationLog.deleteMany({ where: { storeId } });
      await prisma.notificationSetting.deleteMany({ where: { storeId } });
      await prisma.newsletterSubscriber.deleteMany({ where: { storeId } });
      await prisma.store.deleteMany({ where: { id: storeId } });
    }
    if (userId) await prisma.user.deleteMany({ where: { id: userId } });
  });

  it("dispatches enabled channels and enforces marketing unsubscribe", async () => {
    const res = await dispatchStoreNotification({
      storeId,
      eventType: "ORDER_CONFIRMED",
      email: "buyer@test.local",
      phone: "+919876543210",
      vars: { orderNumber: "SO-1", customerName: "Asha", total: "₹500" },
    });
    expect(res.sentCount).toBe(2); // EMAIL + SMS

    const blocked = await dispatchStoreNotification({
      storeId,
      eventType: "ABANDONED_CART",
      email: "unsub@test.local",
      vars: { customerName: "Asha" },
      isMarketing: true,
    });
    expect(blocked.sentCount).toBe(0);
    expect(blocked.skippedCount).toBe(1);
  });
});
