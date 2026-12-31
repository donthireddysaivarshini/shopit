import { prisma } from "@/lib/db";
import { queueStoreEmailTx } from "@/lib/notifications/queue";

const AT_ONCE = 200;

/** Tells shoppers who asked, once, as soon as a product was launched or is back. One that is still sold out waits. */
export async function queueAvailableEmails(now = new Date()): Promise<number> {
  const due = await prisma.$queryRaw<{ id: string }[]>`
    SELECT a.id FROM "ProductAlert" a JOIN "Product" p ON p.id = a."productId" JOIN "Store" s ON s.id = a."storeId"
    WHERE a."notifiedAt" IS NULL AND p.status = 'ACTIVE' AND p."isActive" AND p."deletedAt" IS NULL AND s.status = 'ACTIVE'
      AND (p."launchAt" IS NULL OR p."launchAt" <= ${now}) AND (p."soldOutUntil" IS NULL OR p."soldOutUntil" <= ${now})
      AND (NOT p."trackInventory" OR p."continueSellingOutOfStock" OR CASE WHEN EXISTS (SELECT 1 FROM "ProductVariant" v WHERE v."productId" = p.id AND v."isActive")
        THEN EXISTS (SELECT 1 FROM "ProductVariant" v WHERE v."productId" = p.id AND v."isActive" AND v.inventory > 0) ELSE p.inventory > 0 END)
    ORDER BY a."createdAt" LIMIT ${AT_ONCE}`;
  let queued = 0;
  for (const { id } of due) {
    await prisma.$transaction(async (tx) => {
      // Two workers: only one of them gets the row.
      const { count } = await tx.productAlert.updateMany({ where: { id, notifiedAt: null }, data: { notifiedAt: now } });
      if (count === 0) return;
      const alert = await tx.productAlert.findUniqueOrThrow({ where: { id } });
      await queueStoreEmailTx(tx, { storeId: alert.storeId, type: "PRODUCT_AVAILABLE", key: `${id}:${now.getTime()}`, to: alert.email, payload: { productId: alert.productId } });
      queued++;
    });
  }
  return queued;
}
