"use server";

import { revalidatePath, updateTag } from "next/cache";
import { prisma } from "@/lib/db";
import { refreshStoreCollections } from "@/lib/catalog/collections";
import { recordOpeningStockTx } from "@/lib/inventory";
import { setProductPhotosFromUrlsTx } from "@/lib/media";
import { ForbiddenError, requireStorePermission } from "@/lib/dal";
import { logActivity } from "@/lib/audit";
import { assertEntitlement, EntitlementError } from "@/lib/entitlements";
import { countProductsWithoutGst } from "@/lib/gst/readiness";
import { validateGstin, normalizeIndianPhone } from "@/lib/gstin";
import { themeSchema } from "@/lib/theme";
import { syncLegacyLook, themeTag } from "@/lib/themes/store-themes";
import { slugify } from "@/lib/store-resolution";
import { getSampleProductsForCategory, computeStoreReadiness } from "@/lib/onboarding";
import { generateDefaultPolicies } from "@/lib/policy-templates";
import type { Prisma, ProductCardStyle } from "@/generated/prisma/client";

export type OnboardingActionState = {
  error: string | null;
  success: string | null;
};

const CARD_STYLES: ProductCardStyle[] = ["MINIMAL", "IMAGE_FOCUSED", "QUICK_ADD", "DETAILED"];

async function getChecklistJson(storeId: string): Promise<Record<string, unknown>> {
  const profile = await prisma.storeProfile.findUnique({
    where: { storeId },
    select: { checklistState: true },
  });
  if (profile?.checklistState && typeof profile.checklistState === "object" && !Array.isArray(profile.checklistState)) {
    return profile.checklistState as Record<string, unknown>;
  }
  return {};
}

export async function saveOnboardingBusinessAction(
  storeId: string,
  _prevState: OnboardingActionState,
  formData: FormData
): Promise<OnboardingActionState> {
  void _prevState;
  let actorId: string;
  let currentStep = 1;
  try {
    const ctx = await requireStorePermission(storeId, "THEME_WRITE");
    actorId = ctx.user.id;
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message, success: null };
    throw err;
  }

  const storeName = String(formData.get("storeName") ?? "").trim();
  const businessLegalName = String(formData.get("businessLegalName") ?? "").trim() || null;
  const businessCategory = String(formData.get("businessCategory") ?? "").trim() || "General Retail";
  const rawGstin = String(formData.get("gstin") ?? "").trim();
  const addressLine = String(formData.get("addressLine") ?? "").trim();
  const city = String(formData.get("city") ?? "").trim();
  const pincode = String(formData.get("pincode") ?? "").trim();

  if (pincode && !/^\d{6}$/.test(pincode)) {
    return { error: "Enter a valid 6-digit pincode.", success: null };
  }

  let gstin: string | null = null;
  let stateCode: string | null = null;
  let stateName: string | null = null;

  if (rawGstin) {
    const gstCheck = validateGstin(rawGstin);
    if (!gstCheck.valid) {
      return { error: gstCheck.error ?? "Invalid GSTIN.", success: null };
    }
    gstin = gstCheck.normalized;
    stateCode = gstCheck.stateCode;
    stateName = gstCheck.stateName;
  }

  const existingProfile = await prisma.storeProfile.findUnique({
    where: { storeId },
    select: { onboardingStep: true },
  });
  currentStep = Math.max(existingProfile?.onboardingStep ?? 1, 2);

  await prisma.$transaction(async (tx) => {
    if (storeName) {
      await tx.store.update({ where: { id: storeId }, data: { name: storeName } });
    }
    await tx.storeProfile.upsert({
      where: { storeId },
      create: {
        storeId,
        businessLegalName,
        businessCategory,
        gstin,
        stateCode,
        stateName,
        registeredAddress: { addressLine, city, pincode },
        onboardingStep: currentStep,
      },
      update: {
        businessLegalName,
        businessCategory,
        gstin,
        stateCode,
        stateName,
        registeredAddress: { addressLine, city, pincode },
        onboardingStep: currentStep,
      },
    });
  });

  await logActivity({
    storeId,
    actorUserId: actorId,
    action: "ONBOARDING_BUSINESS_SAVED",
    entityType: "StoreProfile",
    metadata: { businessCategory, hasGstin: Boolean(gstin) },
  });

  revalidatePath(`/dashboard/stores/${storeId}/onboarding`);
  return { error: null, success: "Business details saved." };
}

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

export async function saveOnboardingPaymentsAction(
  storeId: string,
  _prevState: OnboardingActionState,
  formData: FormData
): Promise<OnboardingActionState> {
  void _prevState;
  let actorId: string;
  try {
    const ctx = await requireStorePermission(storeId, "THEME_WRITE");
    actorId = ctx.user.id;
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message, success: null };
    throw err;
  }

  const codEnabled = formData.get("codEnabled") === "on";
  const onlineEnabled = formData.get("onlineEnabled") === "on";
  if (!codEnabled && !onlineEnabled) {
    return { error: "Enable at least one checkout method (Online or COD).", success: null };
  }

  const prevChecklist = await getChecklistJson(storeId);
  const existingProfile = await prisma.storeProfile.findUnique({
    where: { storeId },
    select: { onboardingStep: true },
  });

  const nextChecklist: Prisma.InputJsonObject = {
    ...prevChecklist,
    payments: { codEnabled, onlineEnabled },
  } as Prisma.InputJsonObject;

  await prisma.storeProfile.upsert({
    where: { storeId },
    create: { storeId, checklistState: nextChecklist, onboardingStep: 5 },
    update: {
      checklistState: nextChecklist,
      onboardingStep: Math.max(existingProfile?.onboardingStep ?? 1, 5),
    },
  });

  await logActivity({
    storeId,
    actorUserId: actorId,
    action: "ONBOARDING_PAYMENTS_SAVED",
    entityType: "StoreProfile",
    metadata: { codEnabled, onlineEnabled },
  });

  revalidatePath(`/dashboard/stores/${storeId}/onboarding`);
  return { error: null, success: "Payment preferences saved." };
}

export async function generateOnboardingPoliciesAction(
  storeId: string,
  _prevState: OnboardingActionState,
  formData: FormData
): Promise<OnboardingActionState> {
  void _prevState;
  let actorId: string;
  let storeName = "";
  try {
    const ctx = await requireStorePermission(storeId, "THEME_WRITE");
    actorId = ctx.user.id;
    storeName = ctx.store.name;
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message, success: null };
    throw err;
  }

  const supportEmail = String(formData.get("supportEmail") ?? "").trim();
  const rawPhone = String(formData.get("supportPhone") ?? "").trim();
  const rawWhatsapp = String(formData.get("whatsappNumber") ?? "").trim();

  if (!supportEmail || !supportEmail.includes("@")) {
    return { error: "Enter a valid support email address.", success: null };
  }

  const supportPhone = rawPhone ? (normalizeIndianPhone(rawPhone) ?? rawPhone) : null;
  const whatsappNumber = rawWhatsapp ? (normalizeIndianPhone(rawWhatsapp) ?? rawWhatsapp) : null;

  const profile = await prisma.storeProfile.findUnique({ where: { storeId } });
  const generated = generateDefaultPolicies({
    storeName,
    businessLegalName: profile?.businessLegalName,
    supportEmail,
    supportPhone,
    cityState: profile?.stateName,
  });

  await prisma.$transaction(async (tx) => {
    await tx.storeProfile.upsert({
      where: { storeId },
      create: {
        storeId,
        supportEmail,
        supportPhone,
        whatsappNumber,
        onboardingStep: 6,
      },
      update: {
        supportEmail,
        supportPhone,
        whatsappNumber,
        onboardingStep: Math.max(profile?.onboardingStep ?? 1, 6),
      },
    });

    const written = await tx.policyPage.findMany({ where: { storeId, isCustomised: true }, select: { slug: true } });
    for (const { slug, type, title, contentMd } of generated.filter((g) => !written.some((w) => w.slug === g.slug))) {
      const data = { policyType: type, title, contentMd, isPublished: true };
      await tx.policyPage.upsert({ where: { storeId_slug: { storeId, slug } }, create: { ...data, storeId, slug }, update: data });
    }
  });

  await logActivity({
    storeId,
    actorUserId: actorId,
    action: "ONBOARDING_POLICIES_GENERATED",
    entityType: "PolicyPage",
    metadata: { count: generated.length },
  });

  revalidatePath(`/dashboard/stores/${storeId}/onboarding`);
  return { error: null, success: "Support contact saved and your store policies published. Text you wrote yourself was not changed." };
}

export async function saveOnboardingShippingAction(
  storeId: string,
  _prevState: OnboardingActionState,
  formData: FormData
): Promise<OnboardingActionState> {
  void _prevState;
  let actorId: string;
  try {
    const ctx = await requireStorePermission(storeId, "THEME_WRITE");
    actorId = ctx.user.id;
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message, success: null };
    throw err;
  }

  const originPincode = String(formData.get("originPincode") ?? "").trim();
  const flatRateRupees = Number(formData.get("flatRateRupees") ?? 0);
  const freeAboveRupees = Number(formData.get("freeAboveRupees") ?? 0);

  if (!/^\d{6}$/.test(originPincode)) {
    return { error: "Enter a valid 6-digit dispatch pincode.", success: null };
  }
  if (!Number.isFinite(flatRateRupees) || flatRateRupees < 0 || !Number.isFinite(freeAboveRupees) || freeAboveRupees < 0) {
    return { error: "Shipping rates must be zero or positive numbers.", success: null };
  }

  const prevChecklist = await getChecklistJson(storeId);
  const existingProfile = await prisma.storeProfile.findUnique({
    where: { storeId },
    select: { onboardingStep: true },
  });

  const nextChecklist: Prisma.InputJsonObject = {
    ...prevChecklist,
    shipping: {
      originPincode,
      flatRateInPaise: Math.round(flatRateRupees * 100),
      freeAboveInPaise: Math.round(freeAboveRupees * 100),
    },
  } as Prisma.InputJsonObject;

  await prisma.storeProfile.upsert({
    where: { storeId },
    create: { storeId, checklistState: nextChecklist, onboardingStep: 7 },
    update: {
      checklistState: nextChecklist,
      onboardingStep: Math.max(existingProfile?.onboardingStep ?? 1, 7),
    },
  });

  await logActivity({
    storeId,
    actorUserId: actorId,
    action: "ONBOARDING_SHIPPING_SAVED",
    entityType: "StoreProfile",
    metadata: { originPincode, flatRateRupees },
  });

  revalidatePath(`/dashboard/stores/${storeId}/onboarding`);
  return { error: null, success: "Shipping configuration saved." };
}

export async function publishStoreAction(
  storeId: string,
  _prevState: OnboardingActionState
): Promise<OnboardingActionState> {
  void _prevState;
  let actorId: string;
  let ownerId: string;
  try {
    const ctx = await requireStorePermission(storeId, "BILLING_MANAGE");
    actorId = ctx.user.id;
    ownerId = ctx.store.ownerId;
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

  const [owner, activeProductCount, policyCount, profile] = await Promise.all([
    prisma.user.findUnique({
      where: { id: ownerId },
      select: { emailVerified: true, phoneVerifiedAt: true },
    }),
    prisma.product.count({ where: { storeId, isActive: true, deletedAt: null } }),
    prisma.policyPage.count({ where: { storeId, isPublished: true } }),
    prisma.storeProfile.findUnique({ where: { storeId } }),
  ]);

  const checklist = (profile?.checklistState as Record<string, unknown> | null) ?? {};
  const readiness = computeStoreReadiness({
    ownerVerified: Boolean(owner?.emailVerified || owner?.phoneVerifiedAt),
    activeProductCount,
    policyCount,
    hasSupportContact: Boolean(profile?.supportEmail || profile?.whatsappNumber),
    hasShippingConfigured: Boolean(checklist.shipping),
    productsWithoutGst: await countProductsWithoutGst(storeId),
  });

  if (!readiness.canGoLive) {
    const blockers = readiness.checks
      .filter((c) => c.requiredForLaunch && !c.passed)
      .map((c) => c.label)
      .join(" ");
    return { error: `Cannot publish yet: ${blockers}`, success: null };
  }

  await prisma.$transaction(async (tx) => {
    await tx.store.updateMany({ where: { id: storeId, status: { not: "SUSPENDED" } }, data: { status: "ACTIVE" } });
    await tx.storeProfile.upsert({
      where: { storeId },
      create: { storeId, onboardingStep: 8, onboardingCompletedAt: new Date() },
      update: { onboardingStep: 8, onboardingCompletedAt: new Date() },
    });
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
