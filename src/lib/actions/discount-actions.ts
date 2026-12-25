"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { ForbiddenError, requireStorePermission } from "@/lib/dal";
import { logActivity } from "@/lib/audit";
import { rupeesToPaise } from "@/lib/money";

export type FormState = { error: string | null };

export async function createDiscountAction(storeId: string, _prevState: FormState, formData: FormData): Promise<FormState> {
  let actorId: string;
  try {
    const ctx = await requireStorePermission(storeId, "DISCOUNTS_WRITE");
    actorId = ctx.user.id;
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message };
    throw err;
  }

  const code = String(formData.get("code") ?? "").trim().toUpperCase();
  const type = String(formData.get("type") ?? "PERCENT") as "PERCENT" | "FIXED";
  const rawValue = Number(formData.get("value") ?? 0);
  const expiresAtRaw = String(formData.get("expiresAt") ?? "");
  const minOrderRupees = Number(formData.get("minOrderRupees") ?? 0);
  const maxDiscountRupees = Number(formData.get("maxDiscountRupees") ?? 0);
  const usageLimitTotalRaw = Number(formData.get("usageLimitTotal") ?? 0);
  const firstOrderOnly = formData.get("firstOrderOnly") === "on";
  const isAutomatic = formData.get("isAutomatic") === "on";

  if (!code) return { error: "Discount code is required." };

  if (type === "PERCENT" && (rawValue <= 0 || rawValue > 100)) {
    return { error: "Percent discounts must be between 1 and 100." };
  }
  if (type === "FIXED" && rawValue <= 0) {
    return { error: "Fixed discount amount must be greater than ₹0." };
  }

  const existing = await prisma.discount.findUnique({ where: { storeId_code: { storeId, code } } });
  if (existing) return { error: `Code ${code} already exists.` };

  const created = await prisma.discount.create({
    data: {
      storeId,
      code,
      type,
      value: type === "FIXED" ? rupeesToPaise(rawValue) : Math.round(rawValue),
      isAutomatic,
      minOrderInPaise: minOrderRupees > 0 ? rupeesToPaise(minOrderRupees) : 0,
      maxDiscountInPaise: maxDiscountRupees > 0 ? rupeesToPaise(maxDiscountRupees) : null,
      usageLimitTotal: usageLimitTotalRaw > 0 ? Math.round(usageLimitTotalRaw) : null,
      firstOrderOnly,
      expiresAt: expiresAtRaw ? new Date(expiresAtRaw) : null,
    },
  });

  await logActivity({
    storeId,
    actorUserId: actorId,
    action: "DISCOUNT_CREATED",
    entityType: "Discount",
    entityId: created.id,
    metadata: { code, type },
  });

  revalidatePath(`/dashboard/stores/${storeId}/discounts`);
  return { error: null };
}

export async function toggleDiscountActiveAction(storeId: string, discountId: string): Promise<void> {
  const { user } = await requireStorePermission(storeId, "DISCOUNTS_WRITE");
  const discount = await prisma.discount.findUnique({ where: { id: discountId, storeId } });
  if (!discount) return;

  await prisma.discount.update({ where: { id: discountId }, data: { isActive: !discount.isActive } });
  await logActivity({
    storeId,
    actorUserId: user.id,
    action: "DISCOUNT_TOGGLED",
    entityType: "Discount",
    entityId: discountId,
    metadata: { isActive: !discount.isActive },
  });
  revalidatePath(`/dashboard/stores/${storeId}/discounts`);
}
