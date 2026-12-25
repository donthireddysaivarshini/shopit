import type { CodSettings } from "@/lib/payments/types";

export type CodEligibilityResult =
  | { eligible: true; feeInPaise: number; requireOtp: boolean }
  | { eligible: false; reason: string };

export function evaluateCodEligibility(subtotalInPaise: number, rawSettings?: unknown): CodEligibilityResult {
  const s = (rawSettings && typeof rawSettings === "object" ? rawSettings : {}) as CodSettings;
  const feeInPaise = typeof s.feeInPaise === "number" && s.feeInPaise >= 0 ? Math.round(s.feeInPaise) : 0;
  const minOrderInPaise = typeof s.minOrderInPaise === "number" && s.minOrderInPaise >= 0 ? Math.round(s.minOrderInPaise) : 0;
  const maxOrderInPaise =
    typeof s.maxOrderInPaise === "number" && s.maxOrderInPaise > 0 ? Math.round(s.maxOrderInPaise) : null;
  const requireOtp = Boolean(s.requireOtp);

  if (minOrderInPaise > 0 && subtotalInPaise < minOrderInPaise) {
    return {
      eligible: false,
      reason: `Cash on Delivery is available on orders above ₹${(minOrderInPaise / 100).toFixed(0)}.`,
    };
  }
  if (maxOrderInPaise !== null && subtotalInPaise > maxOrderInPaise) {
    return {
      eligible: false,
      reason: `Cash on Delivery is capped at ₹${(maxOrderInPaise / 100).toFixed(0)}. Please pay online.`,
    };
  }

  return { eligible: true, feeInPaise, requireOtp };
}

export function computeCheckoutTotals(input: {
  subtotalInPaise: number;
  discountInPaise: number;
  freeShippingThresholdInPaise: number;
  flatShippingInPaise: number;
  paymentMethod: string;
  codFeeInPaise?: number;
}) {
  const discountedSubtotal = Math.max(0, input.subtotalInPaise - input.discountInPaise);
  const shippingInPaise =
    input.freeShippingThresholdInPaise <= 0 || input.subtotalInPaise >= input.freeShippingThresholdInPaise
      ? 0
      : Math.max(0, input.flatShippingInPaise);
  const codFeeInPaise = input.paymentMethod === "COD" ? Math.max(0, input.codFeeInPaise ?? 0) : 0;
  const totalInPaise = discountedSubtotal + shippingInPaise + codFeeInPaise;
  return { discountedSubtotal, shippingInPaise, codFeeInPaise, totalInPaise };
}
