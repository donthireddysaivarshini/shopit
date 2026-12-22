import { prisma } from "@/lib/db";

export type PlanEntitlements = {
  maxProducts: number;
  maxStaff: number;
  customDomain: boolean;
  analyticsHistoryDays: number;
  whatsappNotifications: boolean;
  removePoweredBy: boolean;
};

export const DEFAULT_STARTER_ENTITLEMENTS: PlanEntitlements = {
  maxProducts: 50,
  maxStaff: 1,
  customDomain: false,
  analyticsHistoryDays: 30,
  whatsappNotifications: false,
  removePoweredBy: false,
};

export class EntitlementError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "EntitlementError";
    this.code = code;
  }
}

export function parseEntitlements(raw: unknown): PlanEntitlements {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return DEFAULT_STARTER_ENTITLEMENTS;
  }
  const obj = raw as Record<string, unknown>;
  return {
    maxProducts: typeof obj.maxProducts === "number" ? obj.maxProducts : DEFAULT_STARTER_ENTITLEMENTS.maxProducts,
    maxStaff: typeof obj.maxStaff === "number" ? obj.maxStaff : DEFAULT_STARTER_ENTITLEMENTS.maxStaff,
    customDomain: typeof obj.customDomain === "boolean" ? obj.customDomain : DEFAULT_STARTER_ENTITLEMENTS.customDomain,
    analyticsHistoryDays:
      typeof obj.analyticsHistoryDays === "number"
        ? obj.analyticsHistoryDays
        : DEFAULT_STARTER_ENTITLEMENTS.analyticsHistoryDays,
    whatsappNotifications:
      typeof obj.whatsappNotifications === "boolean"
        ? obj.whatsappNotifications
        : DEFAULT_STARTER_ENTITLEMENTS.whatsappNotifications,
    removePoweredBy:
      typeof obj.removePoweredBy === "boolean" ? obj.removePoweredBy : DEFAULT_STARTER_ENTITLEMENTS.removePoweredBy,
  };
}

export function isSubscriptionEntitledNow(
  sub: {
    status: string;
    trialEndsAt: Date | null;
    graceEndsAt: Date | null;
    currentPeriodEnd: Date | null;
  } | null,
  now = new Date()
): boolean {
  if (!sub) return false;
  switch (sub.status) {
    case "ACTIVE":
      return true;
    case "TRIALING":
      return sub.trialEndsAt === null || sub.trialEndsAt > now;
    case "PAST_DUE":
      return sub.graceEndsAt === null || sub.graceEndsAt > now;
    case "CANCELLED":
      return sub.currentPeriodEnd !== null && sub.currentPeriodEnd > now;
    default:
      return false;
  }
}

export async function getStoreEntitlements(storeId: string): Promise<{
  entitled: boolean;
  status: string;
  planKey: string;
  planName: string;
  entitlements: PlanEntitlements;
}> {
  const sub = await prisma.subscription.findUnique({
    where: { storeId },
    include: { plan: true },
  });

  if (!sub) {
    return {
      entitled: false,
      status: "NONE",
      planKey: "none",
      planName: "No active plan",
      entitlements: DEFAULT_STARTER_ENTITLEMENTS,
    };
  }

  return {
    entitled: isSubscriptionEntitledNow(sub),
    status: sub.status,
    planKey: sub.plan.key,
    planName: sub.plan.name,
    entitlements: parseEntitlements(sub.plan.entitlements),
  };
}

export type EntitlementCheckKey = "create_product" | "invite_staff" | "custom_domain";

export async function assertEntitlement(storeId: string, feature: EntitlementCheckKey): Promise<void> {
  const info = await getStoreEntitlements(storeId);
  if (!info.entitled) {
    throw new EntitlementError(
      "SUBSCRIPTION_EXPIRED",
      "Your trial or subscription has expired. Upgrade or renew a plan in Billing to continue."
    );
  }

  if (feature === "create_product") {
    const productCount = await prisma.product.count({
      where: { storeId, deletedAt: null },
    });
    if (productCount >= info.entitlements.maxProducts) {
      throw new EntitlementError(
        "PRODUCT_LIMIT",
        `Your ${info.planName} plan supports up to ${info.entitlements.maxProducts} products (${productCount} currently used). Upgrade your plan to add more.`
      );
    }
  }

  if (feature === "invite_staff") {
    const [activeMembers, pendingInvites] = await Promise.all([
      prisma.storeMember.count({ where: { storeId, isActive: true } }),
      prisma.storeInvite.count({
        where: { storeId, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
      }),
    ]);
    if (activeMembers + pendingInvites >= info.entitlements.maxStaff) {
      throw new EntitlementError(
        "STAFF_LIMIT",
        `Your ${info.planName} plan allows up to ${info.entitlements.maxStaff} team seat(s). Upgrade your plan to invite more staff.`
      );
    }
  }

  if (feature === "custom_domain" && !info.entitlements.customDomain) {
    throw new EntitlementError(
      "CUSTOM_DOMAIN_LOCKED",
      `Custom domains require the Growth or Pro plan (current plan: ${info.planName}).`
    );
  }
}

export async function checkPlanDowngradeCompatibility(
  storeId: string,
  targetPlanId: string
): Promise<{ allowed: true } | { allowed: false; reasons: string[] }> {
  const targetPlan = await prisma.plan.findUnique({ where: { id: targetPlanId } });
  if (!targetPlan) {
    return { allowed: false, reasons: ["Target plan does not exist."] };
  }
  const limits = parseEntitlements(targetPlan.entitlements);

  const [productCount, activeMembers, store] = await Promise.all([
    prisma.product.count({ where: { storeId, deletedAt: null } }),
    prisma.storeMember.count({ where: { storeId, isActive: true } }),
    prisma.store.findUnique({ where: { id: storeId }, select: { customDomain: true, domainStatus: true } }),
  ]);

  const reasons: string[] = [];
  if (productCount > limits.maxProducts) {
    reasons.push(
      `You have ${productCount} active/archived products, exceeding ${targetPlan.name}'s ${limits.maxProducts}-product limit.`
    );
  }
  if (activeMembers > limits.maxStaff) {
    reasons.push(
      `You have ${activeMembers} active team members, exceeding ${targetPlan.name}'s ${limits.maxStaff}-seat limit.`
    );
  }
  if (!limits.customDomain && store?.customDomain && store.domainStatus !== "NONE") {
    reasons.push(
      `Custom domain (${store.customDomain}) is not supported on ${targetPlan.name}. Remove your custom domain first.`
    );
  }

  if (reasons.length > 0) {
    return { allowed: false, reasons };
  }
  return { allowed: true };
}

const PLATFORM_GST_STATE_CODE = "29"; // Karnataka

export function computeSaasGstBreakdown(subtotalInPaise: number, merchantStateCode?: string | null) {
  const safeSubtotal = Math.max(0, Math.round(subtotalInPaise));
  const gstInPaise = Math.round(safeSubtotal * 0.18);
  const isIntraState = merchantStateCode === PLATFORM_GST_STATE_CODE;

  const cgstInPaise = isIntraState ? Math.floor(gstInPaise / 2) : 0;
  const sgstInPaise = isIntraState ? gstInPaise - cgstInPaise : 0;
  const igstInPaise = isIntraState ? 0 : gstInPaise;

  return {
    subtotalInPaise: safeSubtotal,
    gstInPaise,
    cgstInPaise,
    sgstInPaise,
    igstInPaise,
    totalInPaise: safeSubtotal + gstInPaise,
  };
}
