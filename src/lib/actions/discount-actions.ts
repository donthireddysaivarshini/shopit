"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { logActivity } from "@/lib/audit";
import { ForbiddenError, requireStorePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { rupeesToPaise } from "@/lib/money";

export type FormState = { error: string | null };

const amount = (label: string, max = 10_000_000) =>
  z.string().trim().default("").transform((v, ctx) => {
    if (v === "") return null;
    const n = Number(v);
    if (Number.isFinite(n) && n >= 0 && n <= max) return n;
    ctx.addIssue({ code: "custom", message: `${label}: enter a number from 0 to ${max.toLocaleString("en-IN")}.` });
    return z.NEVER;
  });
/** Days are days in India: from 00:00 of the first day to the end of the last day. */
const day = z.string().trim().default("").transform((v, ctx) => {
  if (v === "") return null;
  const date = new Date(`${v}T00:00:00+05:30`);
  if (/^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(date.getTime())) return date;
  ctx.addIssue({ code: "custom", message: "Enter a valid date." });
  return z.NEVER;
});

const discountSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{3,30}$/, "A code has 3 to 30 letters, numbers, - or _."),
  title: z.string().trim().max(80, "The name can have at most 80 characters.").default("").transform((v) => v || null),
  type: z.enum(["PERCENT", "FIXED", "FREE_SHIPPING"], "Choose what the discount gives."),
  value: amount("Value"),
  isAutomatic: z.string().optional().transform((v) => v === "on"),
  minOrderRupees: amount("Smallest order"),
  maxDiscountRupees: amount("Highest discount"),
  usageLimitTotal: amount("Uses in total"),
  usageLimitPerCustomer: amount("Uses per customer", 1000),
  appliesTo: z.enum(["ALL", "PRODUCTS", "COLLECTIONS"]).default("ALL"),
  customerEligibility: z.enum(["EVERYONE", "SIGNED_IN", "FIRST_ORDER"]).default("EVERYONE"),
  startsAt: day,
  expiresAt: day,
});

function readDiscount(formData: FormData) {
  const parsed = discountSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message } as const;
  const { value, minOrderRupees, maxDiscountRupees, usageLimitTotal, usageLimitPerCustomer, expiresAt, ...d } = parsed.data;
  if (d.type === "PERCENT" && !(value && Number.isInteger(value) && value >= 1 && value <= 100)) return { error: "Percent discounts must be a whole number between 1 and 100." } as const;
  if (d.type === "FIXED" && !value) return { error: "Fixed discount amount must be greater than ₹0." } as const;
  if ([usageLimitTotal, usageLimitPerCustomer].some((n) => n !== null && !Number.isInteger(n))) return { error: "Limits are whole numbers." } as const;
  const end = expiresAt && new Date(expiresAt.getTime() + 86_400_000);
  if (d.startsAt && end && end <= d.startsAt) return { error: "The last day is before the first day." } as const;
  return {
    error: null,
    data: {
      ...d, value: d.type === "FIXED" ? rupeesToPaise(value!) : d.type === "PERCENT" ? value! : 0, expiresAt: end, firstOrderOnly: d.customerEligibility === "FIRST_ORDER",
      minOrderInPaise: rupeesToPaise(minOrderRupees ?? 0), maxDiscountInPaise: d.type === "PERCENT" && maxDiscountRupees ? rupeesToPaise(maxDiscountRupees) : null,
      usageLimitTotal: usageLimitTotal || null, usageLimitPerCustomer: usageLimitPerCustomer || null,
    },
  } as const;
}

/** Only products and collections of this store; ids from the browser are looked up again. */
async function readTargets(storeId: string, appliesTo: "ALL" | "PRODUCTS" | "COLLECTIONS", formData: FormData) {
  const ids = formData.getAll(appliesTo === "PRODUCTS" ? "productIds" : "collectionIds").map(String).slice(0, 500);
  if (appliesTo === "ALL") return [];
  const where = { storeId, id: { in: ids } };
  const rows = appliesTo === "PRODUCTS" ? await prisma.product.findMany({ where: { ...where, deletedAt: null }, select: { id: true } }) : await prisma.collection.findMany({ where, select: { id: true } });
  return rows.map(({ id }) => ({ targetType: appliesTo === "PRODUCTS" ? "PRODUCT" : "COLLECTION", targetId: id }));
}

export async function saveDiscountAction(storeId: string, discountId: string | null, _prevState: FormState, formData: FormData): Promise<FormState> {
  void _prevState;
  let actorUserId: string;
  try {
    actorUserId = (await requireStorePermission(storeId, "DISCOUNTS_WRITE")).user.id;
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message };
    throw err;
  }
  const read = readDiscount(formData);
  if (read.error !== null) return { error: read.error };
  const { data } = read;
  const targets = await readTargets(storeId, data.appliesTo, formData);
  if (data.appliesTo !== "ALL" && targets.length === 0) return { error: data.appliesTo === "PRODUCTS" ? "Choose at least one product." : "Choose at least one collection." };

  const existing = discountId ? await prisma.discount.findFirst({ where: { id: discountId, storeId }, include: { _count: { select: { redemptions: true } } } }) : null;
  if (discountId && !existing) return { error: "This discount no longer exists." };
  if (existing && existing.code !== data.code && (existing.usageCount > 0 || existing._count.redemptions > 0)) return { error: "This code was used already, so it cannot be renamed. Make a new discount instead." };
  const taken = await prisma.discount.findUnique({ where: { storeId_code: { storeId, code: data.code } }, select: { id: true } });
  if (taken && taken.id !== discountId) return { error: `Code ${data.code} already exists.` };

  const saved = existing
    ? await prisma.discount.update({ where: { id: existing.id }, data: { ...data, targets: { deleteMany: {}, create: targets } } })
    : await prisma.discount.create({ data: { ...data, storeId, targets: { create: targets } } });
  await logActivity({ storeId, actorUserId, action: existing ? "DISCOUNT_UPDATED" : "DISCOUNT_CREATED", entityType: "Discount", entityId: saved.id, metadata: { code: data.code, type: data.type } });
  revalidatePath(`/dashboard/stores/${storeId}/discounts`);
  redirect(`/dashboard/stores/${storeId}/discounts`);
}

export async function toggleDiscountActiveAction(storeId: string, discountId: string): Promise<void> {
  const { user } = await requireStorePermission(storeId, "DISCOUNTS_WRITE");
  const discount = await prisma.discount.findUnique({ where: { id: discountId, storeId } });
  if (!discount) return;
  await prisma.discount.update({ where: { id: discountId }, data: { isActive: !discount.isActive } });
  await logActivity({ storeId, actorUserId: user.id, action: "DISCOUNT_TOGGLED", entityType: "Discount", entityId: discountId, metadata: { isActive: !discount.isActive } });
  revalidatePath(`/dashboard/stores/${storeId}/discounts`);
}

/** Only a discount nobody used; a used one is switched off, so that old orders can still name it. */
export async function deleteDiscountAction(storeId: string, discountId: string): Promise<FormState> {
  try {
    const { user } = await requireStorePermission(storeId, "DISCOUNTS_WRITE");
    const { count } = await prisma.discount.deleteMany({ where: { id: discountId, storeId, usageCount: 0, redemptions: { none: {} } } });
    if (count === 0) return { error: "This discount was used or no longer exists. Switch it off instead." };
    await logActivity({ storeId, actorUserId: user.id, action: "DISCOUNT_DELETED", entityType: "Discount", entityId: discountId });
    revalidatePath(`/dashboard/stores/${storeId}/discounts`);
    return { error: null };
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message };
    throw err;
  }
}
