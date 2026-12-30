"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { logActivity } from "@/lib/audit";
import { BillingError, cancelPlan, startCheckout } from "@/lib/billing/subscriptions";
import { ForbiddenError, requireStorePermission } from "@/lib/dal";

export type BillingActionState = { error: string | null; success?: string };

const choiceSchema = z.object({ planId: z.string().min(1).max(60), billingCycle: z.enum(["MONTHLY", "YEARLY"]), couponCode: z.string().trim().toUpperCase().max(40).default("") });

/** Opens the payment page. The plan changes only after Razorpay has confirmed the payment (AC-BIL-01). */
export async function subscribeToPlanAction(storeId: string, _prev: BillingActionState, formData: FormData): Promise<BillingActionState> {
  void _prev;
  let url: string;
  try {
    const { user } = await requireStorePermission(storeId, "BILLING_MANAGE");
    const parsed = choiceSchema.safeParse(Object.fromEntries(formData));
    if (!parsed.success) return { error: "Choose one of the plans." };
    const { planId, billingCycle: cycle, couponCode } = parsed.data;
    url = (await startCheckout({ storeId, planId, cycle, couponCode })).url;
    await logActivity({ storeId, actorUserId: user.id, action: "SUBSCRIPTION_CHECKOUT_STARTED", entityType: "Plan", entityId: planId, metadata: { cycle, couponCode: couponCode || null } });
  } catch (err) {
    if (err instanceof ForbiddenError || err instanceof BillingError) return { error: err.message };
    throw err;
  }
  redirect(url);
}

export async function cancelSubscriptionAction(storeId: string): Promise<BillingActionState> {
  try {
    const { user } = await requireStorePermission(storeId, "BILLING_MANAGE");
    const { endsAt } = await cancelPlan(storeId);
    await logActivity({ storeId, actorUserId: user.id, action: "SUBSCRIPTION_CANCEL_SCHEDULED", entityType: "Store", entityId: storeId });
    revalidatePath(`/dashboard/stores/${storeId}`, "layout");
    const day = endsAt?.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });
    return { error: null, success: day ? `Cancelled. Your shop stays open until ${day}.` : "Cancelled." };
  } catch (err) {
    if (err instanceof ForbiddenError || err instanceof BillingError) return { error: err.message };
    throw err;
  }
}
