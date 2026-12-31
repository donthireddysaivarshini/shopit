"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { logActivity } from "@/lib/audit";
import { ForbiddenError, requireStorePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { rupeesToPaise } from "@/lib/money";
import { OrderError } from "@/lib/orders/service";
import { moveKitchenOrder } from "@/lib/ordering/kitchen";
import { orderingSchema, TIME } from "@/lib/ordering/hours";
import { placeOf } from "@/lib/ordering/pickup";
import type { StorePermission } from "@/lib/rbac";

export type FoodState = { error: string | null; success?: string };

class Refused extends Error {}
const fail = (message: string): never => { throw new Refused(message); };

async function asStaff(storeId: string, permission: StorePermission, pages: string[], work: (userId: string) => Promise<string | void>): Promise<FoodState> {
  try {
    const { user } = await requireStorePermission(storeId, permission);
    const success = await work(user.id);
    for (const page of pages) revalidatePath(`/dashboard/stores/${storeId}/${page}`, "layout");
    return { error: null, ...(success ? { success } : {}) };
  } catch (err) {
    if (err instanceof ForbiddenError || err instanceof OrderError || err instanceof Refused) return { error: err.message };
    if (err instanceof z.ZodError) return { error: err.issues[0].message };
    throw err;
  }
}

const groupSchema = z.object({
  id: z.string().max(40).optional(),
  name: z.string().trim().min(1, "Give the choice a name, such as Crust.").max(60, "The name can have at most 60 characters."),
  min: z.number().int().min(0).max(20),
  max: z.number().int().min(1).max(20),
  options: z.array(z.object({
    id: z.string().max(40).optional(),
    name: z.string().trim().min(1, "Every option needs a name.").max(60, "A name can have at most 60 characters."),
    priceRupees: z.number("Enter the extra price as a number.").min(0, "An extra price cannot be below zero.").max(100_000),
    isDefault: z.boolean().default(false),
    isAvailable: z.boolean().default(true),
  })).min(1, "Add at least one option.").max(40, "A choice can have at most 40 options."),
  /** Dishes that offer it. Left out: unchanged. */
  productIds: z.array(z.string().max(40)).max(500).optional(),
}).superRefine((g, ctx) => {
  const say = (message: string) => ctx.addIssue({ code: "custom", message });
  if (g.min > g.max) say("The smallest number cannot be higher than the largest.");
  if (g.min > g.options.length) say(`Shoppers must choose ${g.min}, but there ${g.options.length === 1 ? "is only 1 option" : `are only ${g.options.length} options`}.`);
  if (g.options.filter((o) => o.isDefault).length > g.max) say(`At most ${g.max} can be chosen from the start.`);
  if (new Set(g.options.map((o) => o.name.toLowerCase())).size !== g.options.length) say("Two options have the same name.");
});
export type ChoiceGroupInput = z.input<typeof groupSchema>;

/** Creates or changes a group. Options keep their id, so bags with them stay valid. */
export async function saveChoiceGroupAction(storeId: string, input: ChoiceGroupInput): Promise<FoodState> {
  return asStaff(storeId, "CATALOG_WRITE", ["menu", "products"], async (userId) => {
    const { id, name, min, max, options, productIds } = groupSchema.parse(input);
    await prisma.$transaction(async (tx) => {
      const old = id ? await tx.modifierGroup.findFirst({ where: { id, storeId }, include: { options: { select: { id: true } } } }) : null;
      if (id && !old) fail("This choice no longer exists. Please reload the page.");
      if (!old && (await tx.modifierGroup.count({ where: { storeId } })) >= 100) fail("A store can have at most 100 choices.");
      const data = { name, minChoices: min, maxChoices: max };
      const group = old ? await tx.modifierGroup.update({ where: { id: old.id }, data }) : await tx.modifierGroup.create({ data: { ...data, storeId, sortOrder: await tx.modifierGroup.count({ where: { storeId } }) } });
      const known = new Set(old?.options.map((o) => o.id));
      const kept = options.flatMap((o) => (o.id && known.has(o.id) ? [o.id] : []));
      await tx.modifierOption.deleteMany({ where: { groupId: group.id, id: { notIn: kept } } });
      for (const [sortOrder, o] of options.entries()) {
        const row = { name: o.name, priceInPaise: rupeesToPaise(o.priceRupees), isDefault: o.isDefault, isAvailable: o.isAvailable, sortOrder };
        if (o.id && known.has(o.id)) await tx.modifierOption.update({ where: { id: o.id }, data: row });
        else await tx.modifierOption.create({ data: { ...row, id: randomBytes(6).toString("hex"), groupId: group.id } });
      }
      if (productIds) {
        const wanted = [...new Set(productIds)];
        const own = new Set((await tx.product.findMany({ where: { storeId, deletedAt: null, id: { in: wanted } }, select: { id: true } })).map((p) => p.id));
        if (own.size !== wanted.length) fail("One of the dishes no longer exists. Please reload the page.");
        await tx.productModifierGroup.deleteMany({ where: { groupId: group.id, productId: { notIn: wanted } } });
        const there = new Set((await tx.productModifierGroup.findMany({ where: { groupId: group.id }, select: { productId: true } })).map((r) => r.productId));
        for (const productId of wanted.filter((p) => !there.has(p))) {
          await tx.productModifierGroup.create({ data: { productId, groupId: group.id, sortOrder: await tx.productModifierGroup.count({ where: { productId } }) } });
        }
      }
    });
    await logActivity({ storeId, actorUserId: userId, action: id ? "CHOICE_UPDATED" : "CHOICE_CREATED", entityType: "ModifierGroup", entityId: id, metadata: { name } });
    return "Saved.";
  });
}

export async function deleteChoiceGroupAction(storeId: string, groupId: string): Promise<FoodState> {
  return asStaff(storeId, "CATALOG_WRITE", ["menu", "products"], async (userId) => {
    const { count } = await prisma.modifierGroup.deleteMany({ where: { id: String(groupId), storeId } });
    if (count > 0) await logActivity({ storeId, actorUserId: userId, action: "CHOICE_DELETED", entityType: "ModifierGroup", entityId: groupId });
  });
}

/** "No mushrooms today": the option stays in the list but cannot be chosen. */
export async function setOptionAvailableAction(storeId: string, optionId: string, available: boolean): Promise<FoodState> {
  return asStaff(storeId, "CATALOG_WRITE", ["menu"], async () => {
    await prisma.modifierOption.updateMany({ where: { id: String(optionId), group: { storeId } }, data: { isAvailable: available === true } });
  });
}

/** Until four in the morning in India: the evening is over then, also for a kitchen that closes late. */
function nextMorning(now = new Date()): Date {
  const india = new Date(now.getTime() + 5.5 * 3_600_000);
  const at = Date.UTC(india.getUTCFullYear(), india.getUTCMonth(), india.getUTCDate() + (india.getUTCHours() >= 4 ? 1 : 0), 4) - 5.5 * 3_600_000;
  return new Date(at);
}

export async function setDishSoldOutAction(storeId: string, productId: string, soldOut: boolean): Promise<FoodState> {
  return asStaff(storeId, "CATALOG_WRITE", ["menu", "products"], async (userId) => {
    const { count } = await prisma.product.updateMany({ where: { id: String(productId), storeId, deletedAt: null }, data: { soldOutUntil: soldOut === true ? nextMorning() : null } });
    if (count === 0) fail("This dish no longer exists.");
    await logActivity({ storeId, actorUserId: userId, action: soldOut ? "DISH_SOLD_OUT" : "DISH_AVAILABLE", entityType: "Product", entityId: productId });
  });
}

/** Keeps the rest of the settings: only this group is replaced, under a lock. */
async function saveOrdering(storeId: string, change: (current: unknown) => unknown) {
  await prisma.$transaction(async (tx) => {
    const [row] = await tx.$queryRaw<{ settings: Record<string, unknown> | null }[]>`SELECT settings FROM "Store" WHERE id = ${storeId} FOR UPDATE`;
    const ordering = orderingSchema.parse(change(row.settings?.ordering ?? {}));
    await tx.store.update({ where: { id: storeId }, data: { settings: { ...(row.settings ?? {}), ordering } } });
  });
}

const spanSchema = z.object({ from: z.string().regex(TIME, "Enter the times as 11:00."), to: z.string().regex(TIME, "Enter the times as 22:00.") }).refine((s) => s.from !== s.to, "Opening and closing time are the same.");
const settingsSchema = z.object({
  mode: z.enum(["SHIPPED", "FRESH"]),
  delivery: z.boolean(), pickup: z.boolean(),
  hours: z.array(z.array(spanSchema).max(3, "At most 3 openings per day.")).length(7),
  prepMinutes: z.number("Enter the minutes.").int().min(5, "At least 5 minutes.").max(240, "At most 240 minutes."),
  daysAhead: z.number().int().min(0).max(7),
  pincodes: z.string().max(4000).transform((raw, ctx) => {
    const list = [...new Set(raw.split(/[\s,;]+/).filter(Boolean))];
    const wrong = list.find((p) => !/^[1-9]\d{5}$/.test(p));
    if (wrong) ctx.addIssue({ code: "custom", message: `"${wrong.slice(0, 12)}" is not a pincode of 6 digits.` });
    if (list.length > 300) ctx.addIssue({ code: "custom", message: "At most 300 pincodes." });
    return list;
  }),
  fssai: z.string().trim().regex(/^(\d{14})?$/, "The FSSAI licence number has 14 digits."),
});
export type OrderingInput = z.input<typeof settingsSchema>;

export async function saveOrderingAction(storeId: string, input: OrderingInput): Promise<FoodState> {
  return asStaff(storeId, "SETTINGS_WRITE", ["menu", "settings"], async (userId) => {
    const data = settingsSchema.parse(input);
    if (data.mode === "FRESH" && !data.delivery && !data.pickup) fail("Choose delivery, pickup or both.");
    if (data.mode === "FRESH" && data.pickup && !placeOf(await prisma.storeProfile.findUnique({ where: { storeId }, select: { registeredAddress: true, stateName: true } }))) {
      fail("For pickup, shoppers need your address. Enter it under Settings, Seller details first.");
    }
    await saveOrdering(storeId, (current) => ({ ...(current as object), ...data }));
    await logActivity({ storeId, actorUserId: userId, action: "ORDERING_SETTINGS_UPDATED", entityType: "Store", entityId: storeId, metadata: { mode: data.mode } });
    return "Saved.";
  });
}

/** The one switch for a full kitchen. Staff who prepare orders may use it too. */
export async function pauseOrdersAction(storeId: string, paused: boolean): Promise<FoodState> {
  return asStaff(storeId, "ORDERS_FULFILL", ["kitchen", "menu"], async (userId) => {
    await saveOrdering(storeId, (current) => ({ ...(current as object), paused: paused === true }));
    await logActivity({ storeId, actorUserId: userId, action: paused ? "ORDERS_PAUSED" : "ORDERS_RESUMED", entityType: "Store", entityId: storeId });
  });
}

export async function kitchenStepAction(storeId: string, orderId: string, step: "READY" | "ON_THE_WAY" | "DONE"): Promise<FoodState> {
  return asStaff(storeId, "ORDERS_FULFILL", ["kitchen", "orders"], async (userId) => {
    await moveKitchenOrder({ storeId, orderId: String(orderId), step: z.enum(["READY", "ON_THE_WAY", "DONE"]).parse(step), userId });
  });
}
