import { prisma } from "@/lib/db";

export async function syncExpiredSubscriptionState(storeId: string): Promise<void> {
  const sub = await prisma.subscription.findUnique({ where: { storeId } });
  if (!sub) return;
  const now = new Date();
  if (sub.status === "TRIALING" && sub.trialEndsAt && sub.trialEndsAt <= now) {
    await prisma.subscription.update({ where: { id: sub.id }, data: { status: "EXPIRED" } });
  } else if (sub.status === "PAST_DUE" && sub.graceEndsAt && sub.graceEndsAt <= now) {
    await prisma.subscription.update({ where: { id: sub.id }, data: { status: "EXPIRED" } });
  }
}
