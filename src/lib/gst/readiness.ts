import { loadSellerTax } from "@/lib/checkout/quote";
import { prisma } from "@/lib/db";

/** Products on sale whose invoice would miss something (PO-TAX-04). Null for sellers without GST. */
export async function countProductsWithoutGst(storeId: string): Promise<number | null> {
  const { chargesGst, defaultTax } = await loadSellerTax(storeId);
  if (!chargesGst) return null;
  const noRate = defaultTax.taxClassKey || defaultTax.gstRatePercent !== null ? [] : [{ taxClassKey: null, gstRatePercent: null }];
  return prisma.product.count({ where: { storeId, isActive: true, deletedAt: null, OR: [{ hsnCode: null }, ...noRate] } });
}
