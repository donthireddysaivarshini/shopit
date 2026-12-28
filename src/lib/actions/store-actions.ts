"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { ForbiddenError, requireUser, requireStorePermission } from "@/lib/dal";
import { logActivity } from "@/lib/audit";
import { slugify, isReservedSubdomain } from "@/lib/store-resolution";
import { themeSchema } from "@/lib/theme";
import { extractAndValidateCustomFields } from "@/lib/custom-fields";
import { getStoreRootDomain } from "@/lib/hosts";
import { subdomainDomainRow } from "@/lib/domains";

export type FormState = { error: string | null };

export async function createStoreAction(_prevState: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const name = String(formData.get("name") ?? "").trim();
  const templateId = String(formData.get("templateId") ?? "");
  const requestedSubdomain = slugify(String(formData.get("subdomain") ?? name));

  if (!name || !templateId) {
    return { error: "Store name and template are required." };
  }
  if (!requestedSubdomain || requestedSubdomain.length < 3) {
    return { error: "Subdomain must be at least 3 characters (letters, numbers, hyphens)." };
  }
  if (isReservedSubdomain(requestedSubdomain)) {
    return { error: `"${requestedSubdomain}" is reserved. Please choose another subdomain.` };
  }

  const template = await prisma.template.findUnique({ where: { id: templateId } });
  if (!template) {
    return { error: "Please select a valid template." };
  }

  const existing = await prisma.store.findUnique({ where: { subdomain: requestedSubdomain } });
  if (existing) {
    return { error: `${requestedSubdomain}.${getStoreRootDomain()} is already taken.` };
  }

  const growthPlan = await prisma.plan.findUnique({ where: { key: "growth" } });

  const store = await prisma.$transaction(async (tx) => {
    const created = await tx.store.create({
      data: {
        ownerId: user.id,
        name,
        subdomain: requestedSubdomain,
        templateId: template.id,
        theme: template.defaultTheme as object,
        status: "DRAFT",
        productCardStyle: template.key === "electronics" ? "DETAILED" : "MINIMAL",
      },
    });
    await tx.domain.create({ data: subdomainDomainRow(created) });
    await tx.storeMember.create({
      data: { storeId: created.id, userId: user.id, role: "OWNER", isActive: true },
    });
    await tx.storeProfile.create({
      data: {
        storeId: created.id,
        supportEmail: user.email ?? null,
        onboardingStep: 1,
      },
    });
    if (growthPlan) {
      await tx.subscription.create({
        data: {
          storeId: created.id,
          planId: growthPlan.id,
          status: "TRIALING",
          provider: "MOCK",
          billingCycle: "MONTHLY",
          trialEndsAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
          currentPeriodEnd: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
        },
      });
    }
    return created;
  });

  await logActivity({
    storeId: store.id,
    actorUserId: user.id,
    action: "STORE_CREATED",
    entityType: "Store",
    entityId: store.id,
    metadata: { name, subdomain: requestedSubdomain },
  });

  redirect(`/dashboard/stores/${store.id}`);
}

export async function updateThemeAction(storeId: string, _prevState: FormState, formData: FormData): Promise<FormState> {
  let actorId: string;
  try {
    const ctx = await requireStorePermission(storeId, "THEME_WRITE");
    actorId = ctx.user.id;
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message };
    throw err;
  }

  const parsed = themeSchema.safeParse({
    primaryColor: formData.get("primaryColor"),
    secondaryColor: formData.get("secondaryColor"),
    logoUrl: formData.get("logoUrl") ?? "",
    heroHeadline: formData.get("heroHeadline"),
    heroSubtext: formData.get("heroSubtext"),
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid theme values." };
  }

  await prisma.store.update({ where: { id: storeId }, data: { theme: parsed.data } });
  await logActivity({
    storeId,
    actorUserId: actorId,
    action: "THEME_UPDATED",
    entityType: "Store",
    entityId: storeId,
  });

  revalidatePath(`/dashboard/stores/${storeId}`);
  revalidatePath(`/dashboard/stores/${storeId}/customize`);
  return { error: null };
}

export async function updateStoreNameAction(storeId: string, _prevState: FormState, formData: FormData): Promise<FormState> {
  let actorId: string;
  try {
    const ctx = await requireStorePermission(storeId, "THEME_WRITE");
    actorId = ctx.user.id;
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message };
    throw err;
  }

  const name = String(formData.get("name") ?? "").trim();
  if (!name) return { error: "Store name is required." };

  await prisma.store.update({ where: { id: storeId }, data: { name } });
  await logActivity({
    storeId,
    actorUserId: actorId,
    action: "STORE_NAME_UPDATED",
    entityType: "Store",
    entityId: storeId,
    metadata: { name },
  });

  revalidatePath(`/dashboard/stores/${storeId}`);
  revalidatePath(`/dashboard/stores/${storeId}/settings`);
  return { error: null };
}

const CARD_STYLES = ["MINIMAL", "IMAGE_FOCUSED", "QUICK_ADD", "DETAILED"] as const;

export async function updateProductCardStyleAction(storeId: string, formData: FormData): Promise<void> {
  const { user } = await requireStorePermission(storeId, "THEME_WRITE");
  const style = String(formData.get("productCardStyle") ?? "");
  if (!CARD_STYLES.includes(style as (typeof CARD_STYLES)[number])) return;

  await prisma.store.update({
    where: { id: storeId },
    data: { productCardStyle: style as (typeof CARD_STYLES)[number] },
  });
  await logActivity({
    storeId,
    actorUserId: user.id,
    action: "CARD_STYLE_UPDATED",
    entityType: "Store",
    entityId: storeId,
    metadata: { style },
  });
  revalidatePath(`/dashboard/stores/${storeId}/customize`);
}

export async function updateStoreCustomFieldsAction(
  storeId: string,
  _prevState: FormState,
  formData: FormData
): Promise<FormState> {
  let actorId: string;
  try {
    const ctx = await requireStorePermission(storeId, "THEME_WRITE");
    actorId = ctx.user.id;
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message };
    throw err;
  }

  const definitions = await prisma.customFieldDefinition.findMany({ where: { storeId, scope: "STORE" } });
  const { values: customFields, error } = extractAndValidateCustomFields(formData, definitions);
  if (error) return { error };

  await prisma.store.update({ where: { id: storeId }, data: { customFields } });
  await logActivity({
    storeId,
    actorUserId: actorId,
    action: "STORE_CUSTOM_FIELDS_UPDATED",
    entityType: "Store",
    entityId: storeId,
  });

  revalidatePath(`/dashboard/stores/${storeId}/settings`);
  return { error: null };
}

export async function updateStoreShippingSettingsAction(
  storeId: string,
  _prevState: FormState,
  formData: FormData
): Promise<FormState> {
  let actorId: string;
  try {
    const ctx = await requireStorePermission(storeId, "THEME_WRITE");
    actorId = ctx.user.id;
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message };
    throw err;
  }

  const thresholdRupees = Number(formData.get("freeShippingThresholdRupees") ?? 0);
  const flatRupees = Number(formData.get("flatShippingRupees") ?? 0);
  if (!Number.isFinite(thresholdRupees) || thresholdRupees < 0 || !Number.isFinite(flatRupees) || flatRupees < 0) {
    return { error: "Shipping amounts must be 0 or greater." };
  }

  const freeShippingThresholdInPaise = Math.round(thresholdRupees * 100);
  const flatShippingInPaise = Math.round(flatRupees * 100);

  await prisma.store.update({
    where: { id: storeId },
    data: { freeShippingThresholdInPaise, flatShippingInPaise },
  });

  await logActivity({
    storeId,
    actorUserId: actorId,
    action: "STORE_SHIPPING_UPDATED",
    entityType: "Store",
    entityId: storeId,
    metadata: { freeShippingThresholdInPaise, flatShippingInPaise },
  });

  revalidatePath(`/dashboard/stores/${storeId}/settings`);
  return { error: null };
}
