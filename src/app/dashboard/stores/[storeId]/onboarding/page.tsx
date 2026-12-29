import { checkPagePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { getStorefrontUrl } from "@/lib/storefront-url";
import { parseStoreTheme } from "@/lib/theme";
import { countProductsWithoutGst } from "@/lib/gst/readiness";
import { computeStoreReadiness } from "@/lib/onboarding";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { OnboardingWizard } from "@/components/dashboard/onboarding-wizard";

export default async function OnboardingPage({
  params,
  searchParams,
}: {
  params: Promise<{ storeId: string }>;
  searchParams: Promise<{ step?: string }>;
}) {
  const { storeId } = await params;
  const sp = await searchParams;

  const ctx = await checkPagePermission(storeId, "THEME_WRITE");
  if (!ctx.allowed) {
    return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="run store setup wizard" />;
  }

  const [profile, owner, activeProductCount, sampleProductCount, policies, templates] = await Promise.all([
    prisma.storeProfile.findUnique({ where: { storeId } }),
    prisma.user.findUnique({
      where: { id: ctx.store.ownerId },
      select: { email: true, emailVerified: true, phone: true, phoneVerifiedAt: true },
    }),
    prisma.product.count({ where: { storeId, isActive: true, deletedAt: null } }),
    prisma.product.count({ where: { storeId, isSample: true, deletedAt: null } }),
    prisma.policyPage.findMany({
      where: { storeId, isPublished: true },
      orderBy: { slug: "asc" },
      select: { slug: true, title: true },
    }),
    prisma.template.findMany({
      orderBy: { createdAt: "asc" },
      select: { id: true, key: true, name: true, description: true },
    }),
  ]);

  const checklist = (profile?.checklistState as Record<string, unknown> | null) ?? {};
  const ownerVerified = Boolean(owner?.emailVerified || owner?.phoneVerifiedAt);
  const readiness = computeStoreReadiness({
    ownerVerified,
    activeProductCount,
    policyCount: policies.length,
    hasSupportContact: Boolean(profile?.supportEmail || profile?.whatsappNumber),
    hasShippingConfigured: Boolean(checklist.shipping),
    productsWithoutGst: await countProductsWithoutGst(storeId),
  });

  const requestedStep = Number(sp.step);
  const initialStep =
    Number.isInteger(requestedStep) && requestedStep >= 1 && requestedStep <= 8
      ? requestedStep
      : profile?.onboardingStep ?? 1;

  return (
    <OnboardingWizard
      storeId={ctx.store.id}
      storeName={ctx.store.name}
      smsEnabled={Boolean(process.env.MSG91_AUTH_KEY && process.env.MSG91_TEMPLATE_ID)}
      liveUrl={getStorefrontUrl(ctx.store.subdomain)}
      storeStatus={ctx.store.status}
      productCardStyle={ctx.store.productCardStyle}
      currentTemplateId={ctx.store.templateId}
      templates={templates}
      theme={parseStoreTheme(ctx.store.theme)}
      subscriptionStatus={ctx.store.subscription?.status ?? null}
      subscriptionPlanName={ctx.store.subscription?.plan?.name ?? null}
      isOwner={ctx.role === "OWNER"}
      ownerEmail={owner?.email ?? ctx.user.email ?? ""}
      ownerPhone={owner?.phone ?? ""}
      emailVerified={Boolean(owner?.emailVerified)}
      phoneVerified={Boolean(owner?.phoneVerifiedAt)}
      profile={{
        businessLegalName: profile?.businessLegalName ?? "",
        businessCategory: profile?.businessCategory ?? "General Retail",
        gstin: profile?.gstin ?? "",
        stateName: profile?.stateName ?? "",
        supportEmail: profile?.supportEmail ?? owner?.email ?? "",
        supportPhone: profile?.supportPhone ?? owner?.phone ?? "",
        whatsappNumber: profile?.whatsappNumber ?? owner?.phone ?? "",
        registeredAddress: (profile?.registeredAddress as {
          addressLine?: string;
          city?: string;
          pincode?: string;
        } | null) ?? { addressLine: "", city: "", pincode: "" },
        checklistState: checklist as {
          payments?: { codEnabled?: boolean; onlineEnabled?: boolean };
          shipping?: { originPincode?: string; flatRateInPaise?: number; freeAboveInPaise?: number };
        },
      }}
      activeProductCount={activeProductCount}
      sampleProductCount={sampleProductCount}
      policies={policies}
      readiness={readiness}
      initialStep={initialStep}
    />
  );
}
