"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { logActivity } from "@/lib/audit";
import { ForbiddenError, requireStorePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { rupeesToPaise } from "@/lib/money";
import { refreshStandardPoliciesTx } from "@/lib/seller";

export type SettingsState = { error: string | null; success?: string };

const settingsSchema = z.object({
  orderPrefix: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{1,6}-?$/, "Use 1 to 6 letters or numbers, such as SC-."),
  minOrderRupees: z.coerce.number("Enter the smallest order in rupees.").min(0).max(1_000_000),
  maxPerItem: z.coerce.number("Enter how many of one item a shopper can buy.").int().min(1, "At least 1.").max(99, "At most 99."),
  orderNotes: z.string().optional().transform((v) => v === "on"),
});

export async function updateCheckoutSettingsAction(storeId: string, _prev: SettingsState, formData: FormData): Promise<SettingsState> {
  void _prev;
  try {
    const { user } = await requireStorePermission(storeId, "SETTINGS_WRITE");
    const parsed = settingsSchema.safeParse(Object.fromEntries(formData));
    if (!parsed.success) return { error: parsed.error.issues[0].message };
    const { minOrderRupees, ...rest } = parsed.data;
    const checkout = { ...rest, minOrderInPaise: rupeesToPaise(minOrderRupees) };
    await prisma.$transaction(async (tx) => {
      const [row] = await tx.$queryRaw<{ settings: unknown }[]>`SELECT settings FROM "Store" WHERE id = ${storeId} FOR UPDATE`;
      await tx.store.update({ where: { id: storeId }, data: { settings: { ...(row.settings as object), checkout } } });
    });
    await logActivity({ storeId, actorUserId: user.id, action: "CHECKOUT_SETTINGS_UPDATED", entityType: "Store", entityId: storeId });
    revalidatePath(`/dashboard/stores/${storeId}/settings`);
    return { error: null, success: "Saved." };
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message };
    throw err;
  }
}

const afterSaleSchema = z.object({
  returnsEnabled: z.string().optional().transform((v) => v === "on"),
  windowDays: z.coerce.number("Enter the number of days.").int().min(1, "At least 1 day.").max(90, "At most 90 days."),
  exchangeEnabled: z.string().optional().transform((v) => v === "on"),
  exchangeWindowDays: z.coerce.number("Enter the number of days for exchanges.").int().min(1, "At least 1 day.").max(90, "At most 90 days.").optional(),
  problemDays: z.coerce.number("Enter the number of days for reports.").int().min(1, "At least 1 day.").max(30, "At most 30 days.").optional(),
  conditions: z.string().trim().max(1000, "Write at most 1,000 characters.").default(""),
  shopperCanCancel: z.string().optional().transform((v) => v === "on"),
});

export async function updateAfterSaleSettingsAction(storeId: string, _prev: SettingsState, formData: FormData): Promise<SettingsState> {
  void _prev;
  try {
    const { user } = await requireStorePermission(storeId, "SETTINGS_WRITE");
    const parsed = afterSaleSchema.safeParse(Object.fromEntries(formData));
    if (!parsed.success) return { error: parsed.error.issues[0].message };
    const { returnsEnabled: enabled, windowDays, exchangeEnabled, exchangeWindowDays, problemDays, conditions, shopperCanCancel } = parsed.data;
    const groups = { returns: { enabled, windowDays, exchangeEnabled, exchangeWindowDays: exchangeWindowDays ?? windowDays, ...(problemDays ? { problemDays } : {}), conditions }, cancellation: { customerCanCancelUntil: shopperCanCancel ? "BEFORE_SHIPMENT" : "NEVER" } };
    await prisma.$transaction(async (tx) => {
      const [row] = await tx.$queryRaw<{ settings: unknown }[]>`SELECT settings FROM "Store" WHERE id = ${storeId} FOR UPDATE`;
      await tx.store.update({ where: { id: storeId }, data: { settings: { ...(row.settings as object), ...groups } } });
      await refreshStandardPoliciesTx(tx, storeId);
    });
    await logActivity({ storeId, actorUserId: user.id, action: "RETURN_SETTINGS_UPDATED", entityType: "Store", entityId: storeId, metadata: groups });
    revalidatePath(`/dashboard/stores/${storeId}/settings`);
    return { error: null, success: "Saved." };
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message };
    throw err;
  }
}

const ruleSchema = z
  .object({
    name: z.string().trim().min(1, "Give the rule a name.").max(60),
    minOrderRupees: z.coerce.number("Enter an amount.").min(0).max(10_000_000),
    maxOrderRupees: z.string().trim().default("").transform((v) => (v === "" ? null : Number(v))).refine((v) => v === null || (Number.isFinite(v) && v >= 0), "Enter an amount."),
    chargeRupees: z.coerce.number("Enter the charge.").min(0).max(100_000),
    codAllowed: z.string().optional().transform((v) => v === "on"),
  })
  .refine((r) => r.maxOrderRupees === null || r.maxOrderRupees >= r.minOrderRupees, "The upper amount is below the lower one.");

export async function addShippingRuleAction(storeId: string, _prev: SettingsState, formData: FormData): Promise<SettingsState> {
  void _prev;
  try {
    const { user } = await requireStorePermission(storeId, "SETTINGS_WRITE");
    const parsed = ruleSchema.safeParse(Object.fromEntries(formData));
    if (!parsed.success) return { error: parsed.error.issues[0].message };
    const r = parsed.data;
    const count = await prisma.shippingRule.count({ where: { storeId } });
    if (count >= 20) return { error: "You can have 20 rules." };
    const rule = await prisma.shippingRule.create({
      data: { storeId, name: r.name, minOrderInPaise: rupeesToPaise(r.minOrderRupees), maxOrderInPaise: r.maxOrderRupees === null ? null : rupeesToPaise(r.maxOrderRupees), chargeInPaise: rupeesToPaise(r.chargeRupees), codAllowed: r.codAllowed, sortOrder: count },
    });
    await logActivity({ storeId, actorUserId: user.id, action: "SHIPPING_RULE_CREATED", entityType: "ShippingRule", entityId: rule.id });
    revalidatePath(`/dashboard/stores/${storeId}/settings`);
    return { error: null, success: "Rule added." };
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message };
    throw err;
  }
}

export async function deleteShippingRuleAction(storeId: string, ruleId: string): Promise<void> {
  const { user } = await requireStorePermission(storeId, "SETTINGS_WRITE");
  await prisma.shippingRule.deleteMany({ where: { id: ruleId, storeId } });
  await logActivity({ storeId, actorUserId: user.id, action: "SHIPPING_RULE_DELETED", entityType: "ShippingRule", entityId: ruleId });
  revalidatePath(`/dashboard/stores/${storeId}/settings`);
}
