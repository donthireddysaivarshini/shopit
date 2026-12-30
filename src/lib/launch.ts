import { prisma } from "@/lib/db";
import { isSubscriptionEntitledNow } from "@/lib/entitlements";
import { countProductsWithoutGst } from "@/lib/gst/readiness";
import { computeStoreReadiness, type StoreReadiness } from "@/lib/onboarding";
import { getStoreCheckoutPaymentOptions } from "@/lib/payments/integrations";
import { POLICY_TYPES } from "@/lib/policy-templates";
import { parseStoreTheme } from "@/lib/theme";

/** What still has to be done before shoppers may come in, read from the records the shop itself uses. */
export async function loadReadiness(storeId: string): Promise<StoreReadiness> {
  const [store, readyProducts, sampleProducts, policies, options, liveKeys, productsWithoutGst, orders, themes] = await Promise.all([
    prisma.store.findUniqueOrThrow({
      where: { id: storeId },
      include: { profile: true, subscription: true, owner: { select: { emailVerified: true, phoneVerifiedAt: true } }, domains: { where: { type: "CUSTOM", status: "VERIFIED" }, select: { id: true }, take: 1 } },
    }),
    prisma.product.count({
      where: {
        storeId, status: "ACTIVE", isActive: true, deletedAt: null, isSample: false, priceInPaise: { gt: 0 }, media: { some: {} },
        OR: [{ trackInventory: false }, { continueSellingOutOfStock: true }, { variants: { none: { isActive: true } }, inventory: { gt: 0 } }, { variants: { some: { isActive: true, inventory: { gt: 0 } } } }],
      },
    }),
    prisma.product.count({ where: { storeId, isSample: true, deletedAt: null } }),
    prisma.policyPage.count({ where: { storeId, isPublished: true, slug: { in: POLICY_TYPES.map((p) => p.slug) } } }),
    getStoreCheckoutPaymentOptions(storeId, 100_000),
    prisma.merchantIntegration.count({ where: { storeId, category: "PAYMENT", isEnabled: true, isTestMode: false, provider: { in: ["RAZORPAY", "PHONEPE"] } } }),
    countProductsWithoutGst(storeId),
    prisma.order.count({ where: { storeId } }),
    prisma.storeTheme.findMany({ where: { storeId, role: "PUBLISHED" }, select: { document: true } }),
  ]);
  const p = store.profile;
  const said = (p?.checklistState ?? {}) as { gstAnswer?: string | null; shippingConfirmed?: boolean; policiesConfirmed?: boolean };
  const address = (p?.registeredAddress ?? {}) as { addressLine?: string; city?: string; pincode?: string };
  const missing = Object.entries({
    "legal name": p?.businessLegalName, address: address.addressLine && address.city && address.pincode, state: p?.stateCode, "email for customers": p?.supportEmail, "phone for customers": p?.supportPhone,
    "contact for complaints": p?.grievanceOfficerName && p.grievanceOfficerContact,
  }).filter(([, value]) => !value).map(([name]) => name);
  const hasLogo = Boolean(parseStoreTheme(store.theme).logoUrl) || themes.some((t) => Boolean((t.document as { settings?: { brand?: { logo?: unknown } } } | null)?.settings?.brand?.logo));
  return computeStoreReadiness({
    ownerVerified: Boolean(store.owner.emailVerified || store.owner.phoneVerifiedAt),
    planActive: Boolean(store.subscription && isSubscriptionEntitledNow(store.subscription)),
    readyProducts, sampleProducts,
    paymentMethods: options.length, onlyTestPayments: liveKeys === 0 && !options.some((o) => o.provider === "COD"),
    shippingConfirmed: said.shippingConfirmed === true,
    publishedPolicies: policies, policiesConfirmed: said.policiesConfirmed === true,
    missingDetails: missing, gstAnswered: Boolean(p?.gstin) || said.gstAnswer === "NOT_REGISTERED",
    productsWithoutGst, hasLogo, hasOwnDomain: store.domains.length > 0, hasOrder: orders > 0,
  });
}
