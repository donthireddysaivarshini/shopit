"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { createSystemMenusTx } from "@/lib/navigation";
import { ensureStoreThemeTx } from "@/lib/themes/store-themes";
import { createSystemCollectionsTx } from "@/lib/catalog/collections";
import { ForbiddenError, requireUser, requireStorePermission } from "@/lib/dal";
import { logActivity } from "@/lib/audit";
import { installStarterKit } from "@/lib/starter/install";
import { slugify, isReservedSubdomain } from "@/lib/store-resolution";
import { extractAndValidateCustomFields } from "@/lib/custom-fields";
import { getStoreRootDomain } from "@/lib/hosts";
import { subdomainDomainRow } from "@/lib/domains";
import { refreshStandardPoliciesTx, rememberTx, saveSellerTx, sellerSchema } from "@/lib/seller";
import bcrypt from "bcryptjs";
import { allowAttempt, TOO_MANY } from "@/lib/client-limit";
import { deliverSoon, queueEmail } from "@/lib/notifications/outbox";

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

  const template = await prisma.template.findFirst({ where: { id: templateId, isEnabled: true } });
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
    await createSystemCollectionsTx(tx, created.id);
    await createSystemMenusTx(tx, created.id);
    await ensureStoreThemeTx(tx, created.id, template.key);
    if (template.key === "fashion") {
      // Shown as "Fabric & care" on the product page; ordinary fields the merchant can change or delete.
      await tx.customFieldDefinition.createMany({
        data: [
          { storeId: created.id, scope: "PRODUCT", key: "fabric", label: "Fabric", fieldType: "TEXT", sortOrder: 0 },
          { storeId: created.id, scope: "PRODUCT", key: "care_instructions", label: "Care instructions", fieldType: "TEXTAREA", sortOrder: 1 },
        ],
      });
    }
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

  if (formData.get("withSamples") === "on") {
    // The store exists already; without its samples it is still a working store, and the wizard can load them again.
    try {
      await installStarterKit({ storeId: store.id, userId: user.id, templateKey: template.key });
    } catch (err) {
      console.error("[store] starter content not added:", store.id, err instanceof Error ? err.message : err);
    }
  }

  redirect(`/dashboard/stores/${store.id}`);
}

/** Settings and the first step of the setup wizard save through this one action. */
export async function updateStoreProfileAction(storeId: string, _prev: FormState & { success?: string }, formData: FormData): Promise<FormState & { success?: string }> {
  void _prev;
  try {
    const { user } = await requireStorePermission(storeId, "SETTINGS_WRITE");
    const parsed = sellerSchema.safeParse(Object.fromEntries(formData));
    if (!parsed.success) return { error: parsed.error.issues[0].message };
    await prisma.$transaction(async (tx) => {
      await saveSellerTx(tx, storeId, parsed.data);
      await tx.storeProfile.updateMany({ where: { storeId, onboardingStep: 1 }, data: { onboardingStep: 2 } });
    });
    await logActivity({ storeId, actorUserId: user.id, action: "STORE_DETAILS_UPDATED", entityType: "StoreProfile", metadata: { hasGstin: parsed.data.gstin !== null } });
    revalidatePath(`/dashboard/stores/${storeId}`, "layout");
    revalidatePath("/storefront", "layout");
    return { error: null, success: "Store details saved." };
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message };
    throw err;
  }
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
    const ctx = await requireStorePermission(storeId, "SETTINGS_WRITE");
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
  _prevState: FormState & { success?: string },
  formData: FormData
): Promise<FormState & { success?: string }> {
  let actorId: string;
  try {
    const ctx = await requireStorePermission(storeId, "SETTINGS_WRITE");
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

  await prisma.$transaction(async (tx) => {
    await tx.store.update({ where: { id: storeId }, data: { freeShippingThresholdInPaise, flatShippingInPaise } });
    await rememberTx(tx, storeId, { shippingConfirmed: true });
    await tx.storeProfile.updateMany({ where: { storeId, onboardingStep: { lt: 7 } }, data: { onboardingStep: 7 } });
    await refreshStandardPoliciesTx(tx, storeId);
  });

  await logActivity({
    storeId,
    actorUserId: actorId,
    action: "STORE_SHIPPING_UPDATED",
    entityType: "Store",
    entityId: storeId,
    metadata: { freeShippingThresholdInPaise, flatShippingInPaise },
  });

  revalidatePath(`/dashboard/stores/${storeId}`, "layout");
  return { error: null, success: "Delivery charge saved." };
}

const STORE_KEEP_DAYS = 30;

/** AU-14: closes the store at once and keeps its data for 30 days. */
export async function requestStoreDeletionAction(storeId: string, _prevState: FormState, formData: FormData): Promise<FormState> {
  let ctx: Awaited<ReturnType<typeof requireStorePermission>>;
  try {
    ctx = await requireStorePermission(storeId, "STORE_DELETE");
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message };
    throw err;
  }
  const { user, store } = ctx;

  if (String(formData.get("confirmName") ?? "").trim() !== store.name.trim()) {
    return { error: "The store name does not match." };
  }
  if (!(await allowAttempt("password-confirm", null, { key: user.id!, limit: 5, windowSeconds: 900 }))) {
    return { error: TOO_MANY };
  }
  const owner = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { email: true, passwordHash: true } });
  if (!owner.passwordHash || !(await bcrypt.compare(String(formData.get("password") ?? ""), owner.passwordHash))) {
    return { error: "Password is incorrect." };
  }

  const requestedAt = new Date();
  const purgeOn = new Date(requestedAt.getTime() + STORE_KEEP_DAYS * 24 * 60 * 60 * 1000);
  const logId = await prisma.$transaction(async (tx) => {
    const closed = await tx.store.updateMany({
      where: { id: storeId, status: { not: "SUSPENDED" } },
      data: { status: "SUSPENDED", deletionRequestedAt: requestedAt },
    });
    if (closed.count === 0) return "SUSPENDED" as const;
    return queueEmail(tx, {
      type: "STORE_CLOSED",
      vars: {
        storeName: store.name,
        purgeOn: purgeOn.toLocaleDateString("en-IN", { dateStyle: "long", timeZone: "Asia/Kolkata" }),
      },
      to: owner.email,
      storeId,
      dedupeKey: `store-closed:${storeId}:${requestedAt.getTime()}`,
    });
  });
  if (logId === "SUSPENDED") return { error: "This store is already closed or suspended." };
  await deliverSoon(logId);

  await logActivity({
    storeId,
    actorUserId: user.id!,
    action: "STORE_CLOSED",
    entityType: "Store",
    entityId: storeId,
    metadata: { purgeAfter: purgeOn.toISOString() },
  });
  revalidatePath(`/dashboard/stores/${storeId}`, "layout");
  return { error: null };
}

/** Within the 30 days the owner can reopen the store. It comes back as a draft. */
export async function cancelStoreDeletionAction(storeId: string): Promise<void> {
  const { user } = await requireStorePermission(storeId, "STORE_DELETE");
  const reopened = await prisma.store.updateMany({
    // Only a store closed by its owner; a suspension by the platform has no deletionRequestedAt.
    where: { id: storeId, status: "SUSPENDED", deletionRequestedAt: { not: null } },
    data: { status: "DRAFT", deletionRequestedAt: null },
  });
  if (reopened.count === 0) return;
  await logActivity({ storeId, actorUserId: user.id!, action: "STORE_REOPENED", entityType: "Store", entityId: storeId });
  revalidatePath(`/dashboard/stores/${storeId}`, "layout");
}

const preferencesSchema = z.object({
  maintenanceMode: z.enum(["on", "off"]).transform((v) => v === "on").optional(),
  maintenanceMessage: z.string().trim().max(300, "The message can have at most 300 characters.").transform((v) => v || null).optional(),
  seoTitle: z.string().trim().max(70, "The title can have at most 70 letters.").transform((v) => v || null).optional(),
  seoDescription: z.string().trim().max(320, "The description can have at most 320 letters.").transform((v) => v || null).optional(),
});

/** Closing for a short time, and what search engines show for the home page. Only the fields that were sent change. */
export async function updateStorePreferencesAction(storeId: string, _prev: FormState & { success?: string }, formData: FormData): Promise<FormState & { success?: string }> {
  void _prev;
  try {
    const { user } = await requireStorePermission(storeId, "SETTINGS_WRITE");
    const parsed = preferencesSchema.safeParse(Object.fromEntries(formData));
    if (!parsed.success) return { error: parsed.error.issues[0].message };
    const { maintenanceMode } = parsed.data;
    await prisma.store.update({ where: { id: storeId }, data: parsed.data });
    await logActivity({ storeId, actorUserId: user.id, action: maintenanceMode === undefined ? "SEARCH_TEXTS_UPDATED" : maintenanceMode ? "MAINTENANCE_ON" : "MAINTENANCE_OFF", entityType: "Store", entityId: storeId });
    revalidatePath(`/dashboard/stores/${storeId}`, "layout");
    revalidatePath("/storefront", "layout");
    return { error: null, success: maintenanceMode === undefined ? "Saved." : maintenanceMode ? "Your store is closed for shoppers now." : "Your store is open." };
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message };
    throw err;
  }
}
