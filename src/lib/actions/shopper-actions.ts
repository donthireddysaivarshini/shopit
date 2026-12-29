"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { INDIAN_STATE_CODES, normalizeIndianPhone } from "@/lib/gstin";
import { getAuthenticatedShopper } from "@/lib/shopper-auth";
import { getCart } from "@/lib/cart";
import { resolveSellableLine } from "@/lib/catalog/sellable";
import { allowAttempt, TOO_MANY } from "@/lib/client-limit";
import { fullName } from "@/lib/customers/identity";
import { evaluateDiscountRule } from "@/lib/discounts/evaluator";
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

const mobile = z.string().trim().transform((raw, ctx) => {
  const phone = normalizeIndianPhone(raw);
  if (phone) return phone;
  ctx.addIssue({ code: "custom", message: "Enter a 10-digit Indian mobile number." });
  return z.NEVER;
});
const limited = (max: number, label: string) => z.string().trim().max(max, `${label} can have at most ${max} characters.`);

const profileSchema = z.object({
  firstName: limited(60, "The first name").min(1, "Enter your first name."),
  lastName: limited(60, "The last name").default("").transform((v) => v || null),
  phone: z.string().trim().transform((v) => v || null).pipe(mobile.nullable()),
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

const STATE_CODE = new Map(Object.entries(INDIAN_STATE_CODES).map(([code, name]) => [name.toLowerCase(), code]));
const addressSchema = z.object({
  label: limited(40, "The label").default("").transform((v) => v || "Home"),
  recipientName: limited(120, "The name").min(1, "Enter the name of the person who receives the parcel."),
  phone: mobile,
  addressLine: limited(300, "The address").min(3, "Enter house number and street."),
  addressLine2: limited(200, "The second line").default("").transform((v) => v || null),
  landmark: limited(120, "The landmark").default("").transform((v) => v || null),
  city: limited(100, "The city").min(1, "Enter the city."),
  state: z.string().trim().refine((v) => STATE_CODE.has(v.toLowerCase()), "Choose the state."),
  pincode: z.string().trim().regex(/^[1-9]\d{5}$/, "Enter a valid 6-digit pincode."),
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
  const data = { ...fields, stateCode: STATE_CODE.get(fields.state.toLowerCase())! };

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

export type CouponPreviewResult =
  | { valid: true; code: string; discountInPaise: number; label: string }
  | { valid: false; error: string };

/** The discount for the shopper's real bag. Amounts sent by the browser are not used (B-19). */
export async function previewCouponAction(subdomainParam: string, rawCode: string): Promise<CouponPreviewResult> {
  const target = await getActionStore(subdomainParam);
  if (!target) return { valid: false, error: STORE_UNAVAILABLE };
  const { storeId } = target;

  const code = String(rawCode).trim().toUpperCase().slice(0, 50);
  if (!code) {
    return { valid: false, error: "Enter a coupon code." };
  }

  if (!(await allowAttempt(`coupon:${storeId}`, { limit: 20, windowSeconds: 600 }))) {
    return { valid: false, error: TOO_MANY };
  }

  const items = await getCart(storeId);
  const products = await prisma.product.findMany({
    where: { id: { in: items.map((item) => item.productId) }, storeId },
    include: { variants: true },
  });
  const subtotalInPaise = items.reduce((sum, item) => {
    const line = resolveSellableLine(products.find((p) => p.id === item.productId), item.variantId);
    return sum + (line.ok ? line.unitPriceInPaise * item.quantity : 0);
  }, 0);

  const discount = await prisma.discount.findUnique({
    where: { storeId_code: { storeId, code } },
  });
  // One answer for unknown and switched-off codes, so codes cannot be guessed.
  if (!discount || !discount.isActive) {
    return { valid: false, error: "This code can't be used on this order." };
  }

  return evaluateDiscountRule({ discount, subtotalInPaise });
}
