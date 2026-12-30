import { checkPagePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { getStorefrontUrl } from "@/lib/storefront-url";
import { loadEditorData } from "@/lib/themes/editor-data";
import { getManifest } from "@/templates/registry";
import { SimpleDesign } from "@/components/dashboard/simple-design";
import { BrandStep } from "@/components/dashboard/theme-editor/brand-step";
import { loadReadiness } from "@/lib/launch";
import { getStoreCheckoutPaymentOptions } from "@/lib/payments/integrations";
import { loadSellerDetails } from "@/lib/seller-form";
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

  const [readiness, seller, methods, profile, owner, activeProductCount, sampleProductCount, policies] = await Promise.all([
    loadReadiness(storeId),
    loadSellerDetails(ctx.store),
    getStoreCheckoutPaymentOptions(storeId, 100_000),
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
  ]);

  const templateKey = ctx.store.template.key;
  const editor = getManifest(templateKey) ? await loadEditorData(storeId, templateKey) : null;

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
      brandStep={editor ? (
        <BrandStep
          key={templateKey} storeId={storeId} templateKey={templateKey} document={editor.theme.document} revision={editor.theme.revision} hasChanges={editor.theme.hasChanges}
          isLive={ctx.store.status === "ACTIVE"} choices={editor.choices} library={editor.library}
        />
      ) : <SimpleDesign store={ctx.store} />}
      subscriptionStatus={ctx.store.subscription?.status ?? null}
      subscriptionPlanName={ctx.store.subscription?.plan?.name ?? null}
      isOwner={ctx.role === "OWNER"}
      ownerEmail={owner?.email ?? ctx.user.email ?? ""}
      ownerPhone={owner?.phone ?? ""}
      emailVerified={Boolean(owner?.emailVerified)}
      phoneVerified={Boolean(owner?.phoneVerifiedAt)}
      seller={{ ...seller, supportEmail: seller.supportEmail || owner?.email || "", supportPhone: seller.supportPhone || owner?.phone || "" }}
      paymentMethods={methods.map((m) => ({ label: m.label, description: m.description }))}
      shipping={{ flatShippingInPaise: ctx.store.flatShippingInPaise, freeShippingThresholdInPaise: ctx.store.freeShippingThresholdInPaise }}
      activeProductCount={activeProductCount}
      sampleProductCount={sampleProductCount}
      policies={policies}
      readiness={readiness}
      initialStep={initialStep}
    />
  );
}
