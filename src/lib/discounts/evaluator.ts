export type DiscountRuleInput = {
  code: string;
  type: "PERCENT" | "FIXED";
  value: number;
  isActive: boolean;
  startsAt?: Date | null;
  expiresAt?: Date | null;
  minOrderInPaise?: number;
  maxDiscountInPaise?: number | null;
  usageLimitTotal?: number | null;
  usageLimitPerCustomer?: number | null;
  firstOrderOnly?: boolean;
  usageCount?: number;
};

export type EvaluateDiscountInput = {
  discount: DiscountRuleInput;
  subtotalInPaise: number;
  customerOrderCount?: number;
  customerUsageCount?: number;
  now?: Date;
};

export type EvaluateDiscountResult =
  | { valid: true; code: string; discountInPaise: number; label: string }
  | { valid: false; error: string };

export function evaluateDiscountRule(input: EvaluateDiscountInput): EvaluateDiscountResult {
  const { discount, subtotalInPaise } = input;
  const now = input.now ?? new Date();
  const safeSubtotal = Math.max(0, Math.round(subtotalInPaise));

  if (!discount.isActive) {
    return { valid: false, error: `Coupon "${discount.code}" is currently inactive.` };
  }
  if (discount.startsAt && discount.startsAt > now) {
    return { valid: false, error: `Coupon "${discount.code}" is not active yet.` };
  }
  if (discount.expiresAt && discount.expiresAt < now) {
    return { valid: false, error: `Coupon "${discount.code}" has expired.` };
  }
  if (discount.minOrderInPaise && safeSubtotal < discount.minOrderInPaise) {
    return {
      valid: false,
      error: `Minimum order of ₹${(discount.minOrderInPaise / 100).toFixed(0)} required for "${discount.code}".`,
    };
  }
  if (
    discount.usageLimitTotal !== null &&
    discount.usageLimitTotal !== undefined &&
    (discount.usageCount ?? 0) >= discount.usageLimitTotal
  ) {
    return { valid: false, error: `Coupon "${discount.code}" has reached its maximum usage limit.` };
  }
  if (
    discount.usageLimitPerCustomer !== null &&
    discount.usageLimitPerCustomer !== undefined &&
    (input.customerUsageCount ?? 0) >= discount.usageLimitPerCustomer
  ) {
    return { valid: false, error: `You have already used coupon "${discount.code}" the maximum number of times.` };
  }
  if (discount.firstOrderOnly && (input.customerOrderCount ?? 0) > 0) {
    return { valid: false, error: `Coupon "${discount.code}" is valid for first-time shoppers only.` };
  }

  let discountInPaise =
    discount.type === "PERCENT"
      ? Math.round((safeSubtotal * discount.value) / 100)
      : Math.min(discount.value, safeSubtotal);

  if (discount.maxDiscountInPaise !== null && discount.maxDiscountInPaise !== undefined && discount.maxDiscountInPaise > 0) {
    discountInPaise = Math.min(discountInPaise, discount.maxDiscountInPaise);
  }
  discountInPaise = Math.max(0, Math.min(safeSubtotal, discountInPaise));

  const label =
    discount.type === "PERCENT" ? `${discount.value}% off` : `₹${(discount.value / 100).toFixed(0)} off`;

  return { valid: true, code: discount.code, discountInPaise, label };
}
