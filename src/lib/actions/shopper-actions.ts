"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { normalizeIndianPhone } from "@/lib/gstin";
import { issueOtpChallenge, verifyOtpChallenge } from "@/lib/otp";
import {
  clearShopperSessionCookie,
  getAuthenticatedShopper,
  setShopperSessionCookie,
} from "@/lib/shopper-auth";
import { mergeGuestCartIntoCustomer } from "@/lib/cart";
import { mergeGuestWishlistIntoCustomer } from "@/lib/wishlist";
import { evaluateDiscountRule } from "@/lib/discounts/evaluator";

export type ShopperOtpSendState = {
  error: string | null;
  sent: boolean;
  phone: string;
  devCode?: string;
};

export type ShopperOtpVerifyState = {
  error: string | null;
  verified: boolean;
};

export type ShopperFormState = {
  error: string | null;
  success: string | null;
};

export async function sendShopperOtpAction(
  storeId: string,
  _prev: ShopperOtpSendState,
  formData: FormData
): Promise<ShopperOtpSendState> {
  const rawPhone = String(formData.get("phone") ?? "");
  const phone = normalizeIndianPhone(rawPhone);
  if (!phone) {
    return { error: "Enter a valid 10-digit Indian mobile number.", sent: false, phone: rawPhone };
  }

  const store = await prisma.store.findUnique({ where: { id: storeId }, select: { id: true, status: true } });
  if (!store || store.status !== "ACTIVE") {
    return { error: "Store is not currently accepting shopper sign-ins.", sent: false, phone };
  }

  const issued = await issueOtpChallenge({
    target: phone,
    purpose: "SHOPPER_LOGIN",
    storeId,
  });

  if (!issued.ok) {
    return { error: issued.error, sent: false, phone };
  }

  return {
    error: null,
    sent: true,
    phone,
    devCode: issued.devCode,
  };
}

export async function verifyShopperOtpAction(
  storeId: string,
  subdomainParam: string,
  _prev: ShopperOtpVerifyState,
  formData: FormData
): Promise<ShopperOtpVerifyState> {
  const rawPhone = String(formData.get("phone") ?? "");
  const code = String(formData.get("code") ?? "").trim();
  const phone = normalizeIndianPhone(rawPhone);
  if (!phone) {
    return { error: "Invalid mobile number.", verified: false };
  }

  const result = await verifyOtpChallenge({
    target: phone,
    purpose: "SHOPPER_LOGIN",
    code,
    storeId,
  });
  if (!result.ok) {
    return { error: result.error, verified: false };
  }

  const customer = await prisma.customer.upsert({
    where: { storeId_phone: { storeId, phone } },
    create: { storeId, phone, phoneVerifiedAt: new Date() },
    update: { phoneVerifiedAt: new Date() },
  });

  // Link any historical orders placed with this phone in this store that weren't linked yet
  const rawTenDigit = phone.replace(/^\+91/, "");
  await prisma.order.updateMany({
    where: {
      storeId,
      customerId: null,
      customerPhone: { in: [phone, rawTenDigit, `91${rawTenDigit}`] },
    },
    data: { customerId: customer.id },
  });

  await setShopperSessionCookie({ customerId: customer.id, storeId, phone: customer.phone });
  await Promise.all([
    mergeGuestCartIntoCustomer(storeId, customer.id),
    mergeGuestWishlistIntoCustomer(storeId, customer.id),
  ]);

  revalidatePath(`/storefront/${subdomainParam}`);
  revalidatePath(`/storefront/${subdomainParam}/account`);
  revalidatePath(`/storefront/${subdomainParam}/cart`);
  revalidatePath(`/storefront/${subdomainParam}/wishlist`);
  return { error: null, verified: true };
}

export async function logoutShopperAction(storeId: string, subdomainParam: string): Promise<void> {
  await clearShopperSessionCookie(storeId);
  revalidatePath(`/storefront/${subdomainParam}`);
  revalidatePath(`/storefront/${subdomainParam}/account`);
  revalidatePath(`/storefront/${subdomainParam}/cart`);
  revalidatePath(`/storefront/${subdomainParam}/wishlist`);
}

const profileSchema = z.object({
  name: z.string().trim().min(1, "Name is required.").max(120),
  email: z.string().trim().email("Enter a valid email address.").max(254).or(z.literal("")),
});

export async function updateShopperProfileAction(
  storeId: string,
  subdomainParam: string,
  _prev: ShopperFormState,
  formData: FormData
): Promise<ShopperFormState> {
  const shopper = await getAuthenticatedShopper(storeId);
  if (!shopper) return { error: "Please sign in to update your profile.", success: null };

  const parsed = profileSchema.safeParse({
    name: formData.get("name") ?? "",
    email: formData.get("email") ?? "",
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid profile details.", success: null };
  }

  await prisma.customer.update({
    where: { id: shopper.id },
    data: {
      name: parsed.data.name,
      email: parsed.data.email || null,
    },
  });

  revalidatePath(`/storefront/${subdomainParam}/account`);
  return { error: null, success: "Profile saved." };
}

const addressSchema = z.object({
  label: z.string().trim().min(1).max(40).default("Home"),
  recipientName: z.string().trim().min(1, "Recipient name is required.").max(120),
  phone: z.string().trim().regex(/^[+\d\s()-]{7,20}$/, "Enter a valid phone number."),
  addressLine: z.string().trim().min(3, "Address is required.").max(300),
  city: z.string().trim().min(1, "City is required.").max(100),
  state: z.string().trim().max(100).optional().default(""),
  pincode: z.string().trim().regex(/^\d{6}$/, "Enter a valid 6-digit pincode."),
  isDefault: z.boolean().optional().default(false),
});

export async function saveShopperAddressAction(
  storeId: string,
  subdomainParam: string,
  _prev: ShopperFormState,
  formData: FormData
): Promise<ShopperFormState> {
  const shopper = await getAuthenticatedShopper(storeId);
  if (!shopper) return { error: "Please sign in to save addresses.", success: null };

  const parsed = addressSchema.safeParse({
    label: formData.get("label") ?? "Home",
    recipientName: formData.get("recipientName") ?? "",
    phone: formData.get("phone") ?? shopper.phone,
    addressLine: formData.get("addressLine") ?? "",
    city: formData.get("city") ?? "",
    state: formData.get("state") ?? "",
    pincode: formData.get("pincode") ?? "",
    isDefault: formData.get("isDefault") === "on" || formData.get("isDefault") === "true",
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Please check your address.", success: null };
  }

  const addressId = String(formData.get("addressId") ?? "").trim();

  await prisma.$transaction(async (tx) => {
    const existingCount = await tx.customerAddress.count({
      where: { storeId, customerId: shopper.id },
    });
    const makeDefault = parsed.data.isDefault || existingCount === 0;
    if (makeDefault) {
      await tx.customerAddress.updateMany({
        where: { storeId, customerId: shopper.id },
        data: { isDefault: false },
      });
    }

    if (addressId) {
      const existing = await tx.customerAddress.findFirst({
        where: { id: addressId, storeId, customerId: shopper.id },
      });
      if (!existing) throw new Error("Address not found.");
      await tx.customerAddress.update({
        where: { id: existing.id },
        data: {
          label: parsed.data.label,
          recipientName: parsed.data.recipientName,
          phone: parsed.data.phone,
          addressLine: parsed.data.addressLine,
          city: parsed.data.city,
          state: parsed.data.state || null,
          pincode: parsed.data.pincode,
          isDefault: makeDefault,
        },
      });
    } else {
      await tx.customerAddress.create({
        data: {
          storeId,
          customerId: shopper.id,
          label: parsed.data.label,
          recipientName: parsed.data.recipientName,
          phone: parsed.data.phone,
          addressLine: parsed.data.addressLine,
          city: parsed.data.city,
          state: parsed.data.state || null,
          pincode: parsed.data.pincode,
          isDefault: makeDefault,
        },
      });
    }
  });

  revalidatePath(`/storefront/${subdomainParam}/account`);
  revalidatePath(`/storefront/${subdomainParam}/checkout`);
  return { error: null, success: "Address saved." };
}

export async function setDefaultShopperAddressAction(
  storeId: string,
  subdomainParam: string,
  addressId: string
): Promise<void> {
  const shopper = await getAuthenticatedShopper(storeId);
  if (!shopper) return;

  await prisma.$transaction(async (tx) => {
    const existing = await tx.customerAddress.findFirst({
      where: { id: addressId, storeId, customerId: shopper.id },
    });
    if (!existing) return;
    await tx.customerAddress.updateMany({
      where: { storeId, customerId: shopper.id },
      data: { isDefault: false },
    });
    await tx.customerAddress.update({
      where: { id: existing.id },
      data: { isDefault: true },
    });
  });

  revalidatePath(`/storefront/${subdomainParam}/account`);
  revalidatePath(`/storefront/${subdomainParam}/checkout`);
}

export async function deleteShopperAddressAction(
  storeId: string,
  subdomainParam: string,
  addressId: string
): Promise<void> {
  const shopper = await getAuthenticatedShopper(storeId);
  if (!shopper) return;

  await prisma.customerAddress.deleteMany({
    where: { id: addressId, storeId, customerId: shopper.id },
  });

  revalidatePath(`/storefront/${subdomainParam}/account`);
  revalidatePath(`/storefront/${subdomainParam}/checkout`);
}

export type CouponPreviewResult =
  | { valid: true; code: string; discountInPaise: number; label: string }
  | { valid: false; error: string };

export async function previewCouponAction(
  storeId: string,
  rawCode: string,
  subtotalInPaise: number
): Promise<CouponPreviewResult> {
  const code = rawCode.trim().toUpperCase();
  if (!code) {
    return { valid: false, error: "Enter a coupon code." };
  }

  const discount = await prisma.discount.findUnique({
    where: { storeId_code: { storeId, code } },
  });
  if (!discount) {
    return { valid: false, error: `Coupon "${code}" does not exist.` };
  }

  return evaluateDiscountRule({ discount, subtotalInPaise });
}
