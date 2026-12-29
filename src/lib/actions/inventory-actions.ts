"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { logActivity } from "@/lib/audit";
import { refreshStoreCollections } from "@/lib/catalog/collections";
import { ForbiddenError, requireStorePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { moveStockTx, OutOfStockError } from "@/lib/inventory";

export type AdjustStockState = { error: string | null; balanceAfter?: number };

const adjustSchema = z.object({
  productId: z.string().min(1),
  variantId: z.string().optional().transform((v) => v || null),
  delta: z.coerce
    .number({ message: "Enter by how many pieces the stock changes." })
    .int("Enter whole pieces.")
    .min(-100_000)
    .max(100_000)
    .refine((v) => v !== 0, "Enter by how many pieces the stock changes."),
  reason: z.enum(["MANUAL_ADJUSTMENT", "DAMAGE", "CORRECTION"]),
  note: z.string().trim().max(200).optional(),
});

/** Changes stock by an amount, never to an absolute number, so a sale in between is not lost (AC-INV-04). */
export async function adjustStockAction(storeId: string, _prev: AdjustStockState, formData: FormData): Promise<AdjustStockState> {
  let actorUserId: string;
  try {
    actorUserId = (await requireStorePermission(storeId, "CATALOG_WRITE")).user.id!;
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message };
    throw err;
  }
  const parsed = adjustSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the values." };
  const { productId, variantId, delta, reason, note } = parsed.data;

  const product = await prisma.product.findFirst({
    where: { id: productId, storeId, deletedAt: null },
    select: { name: true, variants: { where: { isActive: true }, select: { id: true } } },
  });
  if (!product || (variantId && !product.variants.some((v) => v.id === variantId))) return { error: "Product not found." };
  if (!variantId && product.variants.length > 0) return { error: "Choose the option whose stock changes." };

  let balanceAfter: number;
  try {
    balanceAfter = await prisma.$transaction((tx) =>
      moveStockTx(tx, { storeId, productId, variantId, delta, reason, note: note || null, actorUserId })
    );
  } catch (err) {
    if (err instanceof OutOfStockError) return { error: "Stock cannot go below zero." };
    throw err;
  }

  await refreshStoreCollections(storeId);
  await logActivity({
    storeId,
    actorUserId,
    action: "STOCK_ADJUSTED",
    entityType: "Product",
    entityId: productId,
    metadata: { variantId, delta, reason, balanceAfter },
  });
  revalidatePath(`/dashboard/stores/${storeId}/inventory`);
  revalidatePath(`/dashboard/stores/${storeId}/inventory/${productId}`);
  return { error: null, balanceAfter };
}
