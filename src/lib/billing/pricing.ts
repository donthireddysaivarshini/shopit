import type { Plan, PlanCoupon } from "@/generated/prisma/client";

/**
 * What a merchant pays Shopit. One place for the pricing page, the billing page, the payment and the
 * invoice, so the four can never differ (BIL-13). Plan prices are without GST.
 */
export type BillingCycle = "MONTHLY" | "YEARLY";
export const GRACE_DAYS = 7;
const GST_PERCENT = 18;

/** Who issues the invoices. Without a GST number Shopit may not add GST, so none is charged. */
export function platformSeller() {
  const gstin = process.env.SHOPIT_GSTIN?.trim().toUpperCase() || null;
  return {
    legalName: process.env.SHOPIT_LEGAL_NAME?.trim() || "Shopit",
    address: process.env.SHOPIT_ADDRESS?.trim() || "",
    gstin,
    stateCode: gstin?.slice(0, 2) ?? null,
  };
}
export const chargesGst = (): boolean => platformSeller().gstin !== null;
/** Said next to every plan price. */
export const taxNote = (): string => (chargesGst() ? `+ ${GST_PERCENT}% GST` : "No GST is added");

export type Amounts = { baseInPaise: number; discountInPaise: number; subtotalInPaise: number; gstInPaise: number; totalInPaise: number };

export function planAmounts(plan: Pick<Plan, "priceInPaise" | "yearlyPriceInPaise">, cycle: BillingCycle, discountPercent = 0): Amounts {
  const baseInPaise = cycle === "YEARLY" ? plan.yearlyPriceInPaise : plan.priceInPaise;
  const discountInPaise = Math.round((baseInPaise * discountPercent) / 100);
  const subtotalInPaise = baseInPaise - discountInPaise;
  const gstInPaise = chargesGst() ? Math.round((subtotalInPaise * GST_PERCENT) / 100) : 0;
  return { baseInPaise, discountInPaise, subtotalInPaise, gstInPaise, totalInPaise: subtotalInPaise + gstInPaise };
}

/** CGST and SGST inside Shopit's own state, IGST everywhere else. The two halves always add up. */
export function splitGst(gstInPaise: number, merchantStateCode: string | null | undefined) {
  if (gstInPaise === 0 || merchantStateCode !== platformSeller().stateCode) return { cgstInPaise: 0, sgstInPaise: 0, igstInPaise: gstInPaise };
  const cgstInPaise = Math.floor(gstInPaise / 2);
  return { cgstInPaise, sgstInPaise: gstInPaise - cgstInPaise, igstInPaise: 0 };
}

export function couponProblem(coupon: PlanCoupon | null, code: string, now = new Date()): string | null {
  if (!coupon || !coupon.isActive || (coupon.expiresAt && coupon.expiresAt <= now)) return `The code "${code}" is not valid any more.`;
  if (coupon.maxRedemptions !== null && coupon.redeemedCount >= coupon.maxRedemptions) return `The code "${code}" has been used up.`;
  return null;
}

/** The same day next month or year; 31 January becomes 28 February. */
export function addCycle(from: Date, cycle: BillingCycle): Date {
  const to = new Date(from);
  const day = to.getUTCDate();
  to.setUTCDate(1);
  to.setUTCMonth(to.getUTCMonth() + (cycle === "YEARLY" ? 12 : 1));
  to.setUTCDate(Math.min(day, new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth() + 1, 0)).getUTCDate()));
  return to;
}
