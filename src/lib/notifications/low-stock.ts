import { prisma } from "@/lib/db";
import { merchantAddressTx, queueStoreEmailTx } from "@/lib/notifications/queue";

/** Once a day per store: what fell to its limit since yesterday, not everything that is low (§11). */
export async function queueLowStockEmails(now = new Date()): Promise<number> {
  const since = new Date(now.getTime() - 24 * 3_600_000);
  const rows = await prisma.$queryRaw<{ storeId: string; name: string; title: string | null; left: number }[]>`
    SELECT DISTINCT p."storeId", p.name, v.title, COALESCE(v.inventory, p.inventory) AS "left"
    FROM "StockMovement" m JOIN "Product" p ON p.id = m."productId" LEFT JOIN "ProductVariant" v ON v.id = m."variantId"
    WHERE m."createdAt" > ${since} AND p."trackInventory" AND p."deletedAt" IS NULL AND p.status = 'ACTIVE'
      AND m."balanceAfter" <= p."lowStockThreshold" AND m."balanceAfter" - m.delta > p."lowStockThreshold"
      AND COALESCE(v.inventory, p.inventory) <= p."lowStockThreshold" ORDER BY p."storeId", p.name, v.title`;
  const stores = Map.groupBy(rows, (r) => r.storeId);
  const day = now.toLocaleDateString("sv-SE", { timeZone: "Asia/Kolkata" });
  for (const [storeId, list] of stores) {
    const reason = [...list.slice(0, 50).map((r) => `${r.name}${r.title ? ` (${r.title})` : ""}: ${r.left} left`), ...(list.length > 50 ? [`and ${list.length - 50} more`] : [])].join("\n");
    await prisma.$transaction(async (tx) => {
      const to = await merchantAddressTx(tx, storeId);
      if (to) await queueStoreEmailTx(tx, { storeId, type: "MERCHANT_LOW_STOCK", key: `${storeId}:${day}`, to, payload: { reason } });
    });
  }
  return stores.size;
}
