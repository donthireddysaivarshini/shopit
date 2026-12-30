"use server";

import { revalidatePath, updateTag } from "next/cache";
import { prisma } from "@/lib/db";
import { refreshStoreCollections } from "@/lib/catalog/collections";
import { recordOpeningStockTx } from "@/lib/inventory";
import { setProductPhotosFromUrlsTx } from "@/lib/media";
import { ForbiddenError, requireStorePermission } from "@/lib/dal";
import { logActivity } from "@/lib/audit";
import { assertEntitlement, EntitlementError } from "@/lib/entitlements";
import { themeSchema } from "@/lib/theme";
import { syncLegacyLook, themeTag } from "@/lib/themes/store-themes";
import { slugify } from "@/lib/store-resolution";
import { loadReadiness } from "@/lib/launch";
import { getSampleProductsForCategory } from "@/lib/onboarding";
import { POLICY_TYPES } from "@/lib/policy-templates";
import { refreshStandardPoliciesTx, rememberTx } from "@/lib/seller";
import type { Prisma, ProductCardStyle } from "@/generated/prisma/client";

export type OnboardingActionState = {
  error: string | null;
  success: string | null;
};

const CARD_STYLES: ProductCardStyle[] = ["MINIMAL", "IMAGE_FOCUSED", "QUICK_ADD", "DETAILED"];

export async function saveOnboardingBrandAction(
  storeId: string,
  _prevState: OnboardingActionState,
  formData: FormData
): Promise<OnboardingActionState> {
  void _prevState;
  let actorId: string;
  let store: { template: { key: string }; announcementEnabled: boolean; announcementText: string | null; announcementLink: string | null };
  try {
    const ctx = await requireStorePermission(storeId, "THEME_WRITE");
    actorId = ctx.user.id;
    store = ctx.store;
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message, success: null };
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
    return { error: parsed.error.issues[0]?.message ?? "Invalid theme settings.", success: null };
  }

  const rawCardStyle = String(formData.get("productCardStyle") ?? "MINIMAL") as ProductCardStyle;
  const productCardStyle = CARD_STYLES.includes(rawCardStyle) ? rawCardStyle : "MINIMAL";
  const rawTemplateId = String(formData.get("templateId") ?? "").trim();
  const validTemplate = rawTemplateId
    ? await prisma.template.findUnique({ where: { id: rawTemplateId }, select: { id: true, key: true } })
    : null;

  const existingProfile = await prisma.storeProfile.findUnique({
    where: { storeId },
    select: { onboardingStep: true },
  });

  await prisma.$transaction(async (tx) => {
    await tx.store.update({
      where: { id: storeId },
      data: {
        theme: parsed.data,
        productCardStyle,
        ...(validTemplate ? { templateId: validTemplate.id } : {}),
      },
    });
    await tx.storeProfile.upsert({
      where: { storeId },
      create: { storeId, onboardingStep: 3 },
      update: { onboardingStep: Math.max(existingProfile?.onboardingStep ?? 1, 3) },
    });
  });

  // The wizard has no draft: what it saves is live at once, as before.
  const actor = { storeId, templateKey: validTemplate?.key ?? store.template.key, userId: actorId };
  const { announcementEnabled, announcementText, announcementLink } = store;
  if (await syncLegacyLook(actor, { theme: parsed.data, announcementEnabled, announcementText, announcementLink }, true)) updateTag(themeTag(storeId));

  await logActivity({
    storeId,
    actorUserId: actorId,
    action: "ONBOARDING_BRAND_SAVED",
    entityType: "Store",
    entityId: storeId,
  });

  revalidatePath(`/dashboard/stores/${storeId}/onboarding`);
  return { error: null, success: "Brand & storefront theme saved." };
}

export async function loadSampleProductsAction(storeId: string): Promise<OnboardingActionState> {
  let actorId: string;
  try {
    const ctx = await requireStorePermission(storeId, "CATALOG_WRITE");
    actorId = ctx.user.id;
    await assertEntitlement(storeId, "create_product");
  } catch (err) {
    if (err instanceof ForbiddenError || err instanceof EntitlementError) {
      return { error: err.message, success: null };
    }
    throw err;
  }

  const existingSamples = await prisma.product.count({
    where: { storeId, isSample: true, deletedAt: null },
  });
  if (existingSamples > 0) {
    return { error: null, success: "Sample products are already loaded." };
  }

  const profile = await prisma.storeProfile.findUnique({
    where: { storeId },
    select: { businessCategory: true, onboardingStep: true },
  });
  const presets = getSampleProductsForCategory(profile?.businessCategory);

  await prisma.$transaction(async (tx) => {
    const created = await tx.product.createManyAndReturn({
    data: presets.map((item, i) => ({
      storeId,
      name: item.name,
      slug: `${slugify(item.name)}-sample-${i + 1}`,
      description: item.description,
      priceInPaise: item.priceInPaise,
      inventory: item.inventory,
      isActive: true,
      status: "ACTIVE",
      publishedAt: new Date(),
      isSample: true,
    })),
    skipDuplicates: true,
    select: { id: true, slug: true },
  });
    await recordOpeningStockTx(tx, storeId, created.map((p) => p.id), actorId);
    for (const product of created) {
      const preset = presets.find((item, i) => `${slugify(item.name)}-sample-${i + 1}` === product.slug);
      await setProductPhotosFromUrlsTx(tx, storeId, product.id, preset?.images ?? []);
    }
  });

  await refreshStoreCollections(storeId);
  await prisma.storeProfile.upsert({
    where: { storeId },
    create: { storeId, sampleProductsLoaded: true, onboardingStep: 4 },
    update: {
      sampleProductsLoaded: true,
      onboardingStep: Math.max(profile?.onboardingStep ?? 1, 4),
    },
  });

  await logActivity({
    storeId,
    actorUserId: actorId,
    action: "ONBOARDING_SAMPLES_LOADED",
    entityType: "Product",
    metadata: { count: presets.length },
  });

  revalidatePath(`/dashboard/stores/${storeId}/onboarding`);
  revalidatePath(`/dashboard/stores/${storeId}/products`);
  return { error: null, success: `Loaded ${presets.length} sample products.` };
}

export async function removeSampleProductsAction(storeId: string): Promise<OnboardingActionState> {
  let actorId: string;
  try {
    const ctx = await requireStorePermission(storeId, "CATALOG_WRITE");
    actorId = ctx.user.id;
    await assertEntitlement(storeId, "create_product");
  } catch (err) {
    if (err instanceof ForbiddenError || err instanceof EntitlementError) {
      return { error: err.message, success: null };
    }
    throw err;
  }

  const samples = await prisma.product.findMany({
    where: { storeId, isSample: true, deletedAt: null },
    select: { id: true, _count: { select: { orderItems: true } } },
  });

  for (const prod of samples) {
    if (prod._count.orderItems > 0) {
      await prisma.product.update({
        where: { id: prod.id },
        data: { isActive: false, status: "ARCHIVED", deletedAt: new Date() },
      });
    } else {
      await prisma.product.delete({ where: { id: prod.id } });
    }
  }

  await prisma.storeProfile.upsert({
    where: { storeId },
    create: { storeId, sampleProductsLoaded: false },
    update: { sampleProductsLoaded: false },
  });

  await logActivity({
    storeId,
    actorUserId: actorId,
    action: "ONBOARDING_SAMPLES_REMOVED",
    entityType: "Product",
    metadata: { count: samples.length },
  });

  revalidatePath(`/dashboard/stores/${storeId}/onboarding`);
  revalidatePath(`/dashboard/stores/${storeId}/products`);
  return { error: null, success: "Sample products removed." };
}

/** Writes the five standard policies from the details of the store. Texts of the merchant are not changed. */
export async function generateOnboardingPoliciesAction(storeId: string): Promise<OnboardingActionState> {
  try {
    const { user } = await requireStorePermission(storeId, "SETTINGS_WRITE");
    const count = await prisma.$transaction(async (tx) => {
      const written = await refreshStandardPoliciesTx(tx, storeId, true);
      await reachStepTx(tx, storeId, 5);
      return written;
    });
    const total = await prisma.policyPage.count({ where: { storeId, isPublished: true } });
    if (total === 0) return { error: "Fill in your store details in step 1 first. The policies need your contact email.", success: null };
    await logActivity({ storeId, actorUserId: user.id, action: "ONBOARDING_POLICIES_GENERATED", entityType: "PolicyPage", metadata: { count } });
    revalidatePath(`/dashboard/stores/${storeId}/onboarding`);
    return { error: null, success: "Your store policies are published. Text you wrote yourself was not changed." };
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message, success: null };
    throw err;
  }
}

/** The merchant says that they have read the texts; nobody else can know. */
export async function confirmPoliciesAction(storeId: string): Promise<OnboardingActionState> {
  try {
    const { user } = await requireStorePermission(storeId, "SETTINGS_WRITE");
    if ((await prisma.policyPage.count({ where: { storeId, isPublished: true, slug: { in: POLICY_TYPES.map((p) => p.slug) } } })) < POLICY_TYPES.length) return { error: "Publish all five policies first.", success: null };
    await prisma.$transaction(async (tx) => {
      await rememberTx(tx, storeId, { policiesConfirmed: true });
      await reachStepTx(tx, storeId, 6);
    });
    await logActivity({ storeId, actorUserId: user.id, action: "POLICIES_CONFIRMED", entityType: "PolicyPage" });
    revalidatePath(`/dashboard/stores/${storeId}/onboarding`);
    return { error: null, success: "Thank you, confirmed." };
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message, success: null };
    throw err;
  }
}

/** Where the wizard opens next time. */
async function reachStepTx(tx: Prisma.TransactionClient, storeId: string, step: number): Promise<void> {
  await tx.storeProfile.updateMany({ where: { storeId, onboardingStep: { lt: step } }, data: { onboardingStep: step } });
}

export async function publishStoreAction(
  storeId: string,
  _prevState: OnboardingActionState
): Promise<OnboardingActionState> {
  void _prevState;
  let actorId: string;
  try {
    const ctx = await requireStorePermission(storeId, "BILLING_MANAGE");
    actorId = ctx.user.id;
    // Only the platform lifts a suspension; a closed store is reopened in its settings.
    if (ctx.store.status === "SUSPENDED") {
      return {
        error: ctx.store.deletionRequestedAt
          ? "This store is closed. Reopen it in the store settings first."
          : "This store is suspended. Please contact support.",
        success: null,
      };
    }
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message, success: null };
    throw err;
  }

  const { canGoLive, checks } = await loadReadiness(storeId);
  if (!canGoLive) return { error: `Not possible yet: ${checks.filter((c) => c.requiredForLaunch && !c.passed).map((c) => c.label).join(". ")}.`, success: null };

  await prisma.$transaction(async (tx) => {
    await tx.store.updateMany({ where: { id: storeId, status: { not: "SUSPENDED" } }, data: { status: "ACTIVE" } });
    await tx.store.updateMany({ where: { id: storeId, publishedAt: null }, data: { publishedAt: new Date() } });
    await tx.storeProfile.update({ where: { storeId }, data: { onboardingStep: 8, onboardingCompletedAt: new Date() } });
  });

  await logActivity({
    storeId,
    actorUserId: actorId,
    action: "STORE_PUBLISHED",
    entityType: "Store",
    entityId: storeId,
  });

  revalidatePath(`/dashboard/stores/${storeId}`);
  revalidatePath(`/dashboard/stores/${storeId}/onboarding`);
  return { error: null, success: "Your store is now LIVE!" };
}

/** The store becomes private again; orders and data stay. Going live again asks for the same checklist. */
export async function unpublishStoreAction(storeId: string): Promise<OnboardingActionState> {
  try {
    const { user } = await requireStorePermission(storeId, "BILLING_MANAGE");
    const { count } = await prisma.store.updateMany({ where: { id: storeId, status: "ACTIVE" }, data: { status: "DRAFT" } });
    if (count === 0) return { error: "This store is not live.", success: null };
    await logActivity({ storeId, actorUserId: user.id, action: "STORE_UNPUBLISHED", entityType: "Store", entityId: storeId });
    revalidatePath(`/dashboard/stores/${storeId}`, "layout");
    revalidatePath("/storefront", "layout");
    return { error: null, success: "Your store is private now. Shoppers cannot open it." };
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message, success: null };
    throw err;
  }
}
