import { prisma } from "@/lib/db";
import { deliverSoon, queueEmail } from "@/lib/notifications/outbox";
import { getAppOrigin } from "@/lib/storefront-url";

/** The provider refused the keys: the method disappears from the checkout and the owner is told (AC-PAY-08). */
export async function reportRefusedKeys(storeId: string, provider: string): Promise<void> {
  const { count } = await prisma.merchantIntegration.updateMany({
    where: { storeId, provider, OR: [{ lastTestStatus: null }, { lastTestStatus: { not: "ERROR" } }] },
    data: { lastTestStatus: "ERROR", lastTestError: "The provider refused the keys.", lastErrorAt: new Date(), lastTestedAt: new Date() },
  });
  if (count === 0) return; // told already
  await tellOwner(storeId, `keys-refused:${storeId}:${provider}:${Date.now()}`, (store) => ({
    type: "MERCHANT_KEYS_REFUSED", vars: { storeName: store.name, provider, url: `${getAppOrigin()}/dashboard/stores/${storeId}/integrations` },
  }));
}

/** Money arrived for an order that was closed or paid already (AC-PAY-05). */
export async function reportSurplusPayment(storeId: string, orderId: string, paymentId: string): Promise<void> {
  const order = await prisma.order.findFirst({ where: { id: orderId, storeId }, select: { orderNumber: true } });
  if (!order) return;
  await tellOwner(storeId, `surplus:${paymentId}`, (store) => ({
    type: "MERCHANT_SURPLUS_PAYMENT", vars: { storeName: store.name, orderNumber: order.orderNumber, url: `${getAppOrigin()}/dashboard/stores/${storeId}/orders/${orderId}` },
  }));
}

type Alert =
  | { type: "MERCHANT_KEYS_REFUSED"; vars: { storeName: string; provider: string; url: string } }
  | { type: "MERCHANT_SURPLUS_PAYMENT"; vars: { storeName: string; orderNumber: string; url: string } };

async function tellOwner(storeId: string, dedupeKey: string, build: (store: { name: string }) => Alert): Promise<void> {
  try {
    const store = await prisma.store.findUnique({ where: { id: storeId }, select: { name: true, owner: { select: { email: true } } } });
    if (store?.owner.email) await deliverSoon(await queueEmail(prisma, { ...build(store), to: store.owner.email, storeId, dedupeKey }));
  } catch (err) {
    console.error("[payments] owner could not be told:", err instanceof Error ? err.message : "unknown error");
  }
}
