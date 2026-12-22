"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { ForbiddenError, requireStorePermission } from "@/lib/dal";
import { logActivity } from "@/lib/audit";
import { checkPlanDowngradeCompatibility } from "@/lib/entitlements";
import { getBillingProvider, type BillingCycle } from "@/lib/billing/provider";
import { getOrigin, getWebhookOrigin } from "@/lib/request-origin";

export type BillingActionState = { error: string | null };

export async function subscribeToPlanAction(
  storeId: string,
  _prevState: BillingActionState,
  formData: FormData
): Promise<BillingActionState> {
  void _prevState;
  let userId: string;
  let userEmail: string;
  try {
    const ctx = await requireStorePermission(storeId, "BILLING_MANAGE");
    userId = ctx.user.id;
    userEmail = ctx.user.email ?? "";
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message };
    throw err;
  }

  const planId = String(formData.get("planId") ?? "");
  const rawCycle = String(formData.get("billingCycle") ?? "MONTHLY").toUpperCase();
  const billingCycle: BillingCycle = rawCycle === "YEARLY" ? "YEARLY" : "MONTHLY";
  const rawCoupon = String(formData.get("couponCode") ?? "").trim().toUpperCase();

  const plan = await prisma.plan.findUnique({ where: { id: planId } });
  if (!plan) {
    return { error: "Selected plan not found." };
  }

  const existing = await prisma.subscription.findUnique({ where: { storeId } });
  if (
    existing?.status === "ACTIVE" &&
    existing.planId === planId &&
    existing.billingCycle === billingCycle &&
    !existing.cancelAtPeriodEnd
  ) {
    redirect(`/dashboard/stores/${storeId}/billing`);
  }

  // Enforce plan downgrade checks against current store usage
  const downgradeCheck = await checkPlanDowngradeCompatibility(storeId, planId);
  if (!downgradeCheck.allowed) {
    return { error: downgradeCheck.reasons.join(" ") };
  }

  // Validate promo coupon if provided
  let appliedCouponCode: string | null = null;
  let discountPercent = 0;
  if (rawCoupon) {
    const coupon = await prisma.planCoupon.findUnique({ where: { code: rawCoupon } });
    if (!coupon || !coupon.isActive || (coupon.expiresAt && coupon.expiresAt < new Date())) {
      return { error: `Coupon code "${rawCoupon}" is invalid or expired.` };
    }
    if (coupon.maxRedemptions !== null && coupon.redeemedCount >= coupon.maxRedemptions) {
      return { error: `Coupon code "${rawCoupon}" has reached its redemption limit.` };
    }
    appliedCouponCode = coupon.code;
    discountPercent = Math.min(90, Math.max(1, coupon.discountPercent));
  }

  const baseAmount = billingCycle === "YEARLY" && plan.yearlyPriceInPaise > 0 ? plan.yearlyPriceInPaise : plan.priceInPaise;
  const discountInPaise = discountPercent > 0 ? Math.round((baseAmount * discountPercent) / 100) : 0;
  const subtotalInPaise = Math.max(100, baseAmount - discountInPaise);

  const provider = getBillingProvider();

  const subscription = existing
    ? await prisma.subscription.update({
        where: { storeId },
        data: {
          planId: existing.status === "ACTIVE" ? existing.planId : planId,
          provider: provider.name,
          billingCycle,
          cancelAtPeriodEnd: false,
        },
      })
    : await prisma.subscription.create({
        data: {
          storeId,
          planId,
          status: "PENDING",
          provider: provider.name,
          billingCycle,
        },
      });

  const checkout = await provider.createSubscription({
    storeId,
    subscriptionId: subscription.id,
    planKey: plan.key,
    razorpayPlanId: billingCycle === "YEARLY" ? plan.razorpayPlanYearlyId : plan.razorpayPlanMonthlyId,
    amountInPaise: subtotalInPaise,
    billingCycle,
    customerEmail: userEmail,
    redirectUrl: `${await getOrigin()}/dashboard/stores/${storeId}/billing`,
    callbackUrl: `${getWebhookOrigin()}/api/webhooks/razorpay/billing`,
  });

  await prisma.subscription.update({
    where: { id: subscription.id },
    data: { providerSubscriptionId: checkout.providerSubscriptionId },
  });

  await prisma.payment.upsert({
    where: { merchantTransactionId: `sub_${subscription.id}_pending` },
    create: {
      purpose: "SUBSCRIPTION_MANDATE",
      status: "INITIATED",
      amountInPaise: subtotalInPaise,
      merchantTransactionId: `sub_${subscription.id}_pending`,
      subscriptionId: subscription.id,
      rawResponse: {
        targetPlanId: plan.id,
        billingCycle,
        couponCode: appliedCouponCode,
        discountInPaise,
        baseAmountInPaise: baseAmount,
      },
    },
    update: {
      status: "INITIATED",
      amountInPaise: subtotalInPaise,
      rawResponse: {
        targetPlanId: plan.id,
        billingCycle,
        couponCode: appliedCouponCode,
        discountInPaise,
        baseAmountInPaise: baseAmount,
      },
    },
  });

  await logActivity({
    storeId,
    actorUserId: userId,
    action: "SUBSCRIPTION_CHECKOUT_STARTED",
    entityType: "Subscription",
    entityId: subscription.id,
    metadata: { planKey: plan.key, billingCycle, couponCode: appliedCouponCode },
  });

  redirect(checkout.redirectUrl);
}

export async function cancelSubscriptionAction(storeId: string): Promise<void> {
  const { user } = await requireStorePermission(storeId, "BILLING_MANAGE");
  const sub = await prisma.subscription.findUnique({ where: { storeId } });
  if (!sub || (sub.status !== "ACTIVE" && sub.status !== "TRIALING" && sub.status !== "PAST_DUE")) {
    return;
  }

  if (sub.provider === "RAZORPAY" && sub.providerSubscriptionId) {
    await getBillingProvider().cancelSubscription(sub.providerSubscriptionId, true);
  }

  await prisma.subscription.update({
    where: { id: sub.id },
    data: {
      cancelAtPeriodEnd: true,
      ...(sub.status === "TRIALING" ? { status: "CANCELLED" } : {}),
    },
  });

  await logActivity({
    storeId,
    actorUserId: user.id,
    action: "SUBSCRIPTION_CANCEL_SCHEDULED",
    entityType: "Subscription",
    entityId: sub.id,
  });

  revalidatePath(`/dashboard/stores/${storeId}/billing`);
}

export async function syncExpiredSubscriptionState(storeId: string): Promise<void> {
  const sub = await prisma.subscription.findUnique({ where: { storeId } });
  if (!sub) return;
  const now = new Date();
  if (sub.status === "TRIALING" && sub.trialEndsAt && sub.trialEndsAt <= now) {
    await prisma.subscription.update({ where: { id: sub.id }, data: { status: "EXPIRED" } });
  } else if (sub.status === "PAST_DUE" && sub.graceEndsAt && sub.graceEndsAt <= now) {
    await prisma.subscription.update({ where: { id: sub.id }, data: { status: "EXPIRED" } });
  }
}
