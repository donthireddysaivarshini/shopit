"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { getAuthenticatedShopper } from "@/lib/shopper-auth";
import { addressFields, mobileField, stateCodeOf } from "@/lib/checkout/address";
import { fullName } from "@/lib/customers/identity";
import { getActionStore, STORE_UNAVAILABLE } from "@/lib/request-store";

export type ShopperFormState = { error: string | null; success?: string };

const SIGN_IN = "Please sign in again.";
const MAX_ADDRESSES = 10;

async function signedIn(param: string) {
  const target = await getActionStore(param);
  if (!target) return { error: STORE_UNAVAILABLE } as const;
  const shopper = await getAuthenticatedShopper(target.storeId);
  return shopper ? ({ error: null, shopper, storeId: target.storeId, path: target.path } as const) : ({ error: SIGN_IN } as const);
}

const limited = (max: number, label: string) => z.string().trim().max(max, `${label} can have at most ${max} characters.`);

const profileSchema = z.object({
  firstName: limited(60, "The first name").min(1, "Enter your first name."),
  lastName: limited(60, "The last name").default("").transform((v) => v || null),
  phone: z.string().trim().transform((v) => v || null).pipe(mobileField.nullable()),
  acceptsMarketing: z.string().optional().transform((v) => v === "on"),
});

/** The email is not here: it is the identity and needs a confirmed code. */
export async function updateShopperProfileAction(param: string, _prev: ShopperFormState, formData: FormData): Promise<ShopperFormState> {
  void _prev;
  const who = await signedIn(param);
  if (who.error !== null) return { error: who.error };
  const { shopper, storeId, path } = who;
  const parsed = profileSchema.safeParse({ ...Object.fromEntries(formData), phone: String(formData.get("phone") ?? "").trim() });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { phone, acceptsMarketing, ...names } = parsed.data;
  if (phone && phone !== shopper.phone && (await prisma.customer.count({ where: { storeId, phone, id: { not: shopper.id } } })) > 0) {
    return { error: "This number cannot be saved here. You can still use it in your addresses." };
  }
  await prisma.customer.update({
    where: { id: shopper.id },
    data: {
      ...names, name: fullName(names.firstName, names.lastName), phone, acceptsMarketing,
      ...(acceptsMarketing !== shopper.acceptsMarketing ? { marketingConsentAt: acceptsMarketing ? new Date() : null } : {}),
    },
  });
  revalidatePath(`${path}/account`, "layout");
  return { error: null, success: "Saved." };
}

const addressSchema = z.object({
  label: limited(40, "The label").default("").transform((v) => v || "Home"),
  recipientName: limited(120, "The name").min(1, "Enter the name of the person who receives the parcel."),
  phone: mobileField,
  ...addressFields,
  isDefault: z.string().optional().transform((v) => v === "on"),
});

export async function saveShopperAddressAction(param: string, addressId: string | null, _prev: ShopperFormState, formData: FormData): Promise<ShopperFormState> {
  void _prev;
  const who = await signedIn(param);
  if (who.error !== null) return { error: who.error };
  const { shopper, storeId, path } = who;
  const parsed = addressSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { isDefault, ...fields } = parsed.data;
  const data = { ...fields, stateCode: stateCodeOf(fields.state)! };

  const error = await prisma.$transaction(async (tx) => {
    // One change at a time per customer, so there is always exactly one default.
    await tx.$executeRaw`SELECT 1 FROM "Customer" WHERE id = ${shopper.id} FOR UPDATE`;
    const own = await tx.customerAddress.findMany({ where: { storeId, customerId: shopper.id }, select: { id: true, isDefault: true } });
    const existing = own.find((a) => a.id === addressId);
    if (addressId && !existing) return "This address no longer exists.";
    if (!addressId && own.length >= MAX_ADDRESSES) return `You can save ${MAX_ADDRESSES} addresses. Delete one first.`;
    const makeDefault = isDefault || own.length === 0 || existing?.isDefault === true;
    if (makeDefault) await tx.customerAddress.updateMany({ where: { storeId, customerId: shopper.id }, data: { isDefault: false } });
    if (existing) await tx.customerAddress.update({ where: { id: existing.id }, data: { ...data, isDefault: makeDefault } });
    else await tx.customerAddress.create({ data: { ...data, storeId, customerId: shopper.id, isDefault: makeDefault } });
    return null;
  });
  if (error) return { error };
  revalidatePath(`${path}/account`, "layout");
  revalidatePath(`${path}/checkout`);
  return { error: null, success: "Address saved." };
}

export async function setDefaultShopperAddressAction(param: string, addressId: string): Promise<void> {
  const who = await signedIn(param);
  if (who.error !== null) return;
  const { shopper, storeId, path } = who;
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT 1 FROM "Customer" WHERE id = ${shopper.id} FOR UPDATE`;
    if (!(await tx.customerAddress.findFirst({ where: { id: addressId, storeId, customerId: shopper.id }, select: { id: true } }))) return;
    await tx.customerAddress.updateMany({ where: { storeId, customerId: shopper.id }, data: { isDefault: false } });
    await tx.customerAddress.update({ where: { id: addressId }, data: { isDefault: true } });
  });
  revalidatePath(`${path}/account`, "layout");
  revalidatePath(`${path}/checkout`);
}

/** When the default goes, the newest of the others takes its place. */
export async function deleteShopperAddressAction(param: string, addressId: string): Promise<void> {
  const who = await signedIn(param);
  if (who.error !== null) return;
  const { shopper, storeId, path } = who;
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT 1 FROM "Customer" WHERE id = ${shopper.id} FOR UPDATE`;
    await tx.customerAddress.deleteMany({ where: { id: addressId, storeId, customerId: shopper.id } });
    const left = await tx.customerAddress.findMany({ where: { storeId, customerId: shopper.id }, orderBy: { updatedAt: "desc" } });
    if (left.length > 0 && !left.some((a) => a.isDefault)) await tx.customerAddress.update({ where: { id: left[0].id }, data: { isDefault: true } });
  });
  revalidatePath(`${path}/account`, "layout");
  revalidatePath(`${path}/checkout`);
}
