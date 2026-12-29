import type { DiscountEligibility, DiscountScope, DiscountType } from "@/generated/prisma/client";
import { formatPaise } from "@/lib/money";

/** The rules of one discount, without database (CUSTOMER_STOREFRONT §5.6). */
export type DiscountRule = {
  code: string;
  type: DiscountType;
  value: number;
  isActive: boolean;
  isAutomatic: boolean;
  startsAt: Date | null;
  expiresAt: Date | null;
  minOrderInPaise: number;
  maxDiscountInPaise: number | null;
  usageLimitTotal: number | null;
  usageLimitPerCustomer: number | null;
  usageCount: number;
  appliesTo: DiscountScope;
  customerEligibility: DiscountEligibility;
  targets: { targetType: string; targetId: string }[];
};
export type DiscountLine = { productId: string; collectionIds: string[]; grossInPaise: number };
/** Null where it is not known yet, for example before a guest typed an email. The order checks again. */
export type DiscountCustomer = { signedIn: boolean; earlierOrders: number | null; earlierUses: number | null };

export type DiscountResult =
  | { valid: true; amountInPaise: number; freeShipping: boolean; eligible: boolean[] }
  | { valid: false; error: string };

/** One text for wrong, ended, used-up and unsuitable codes, so codes cannot be guessed. */
export const COUPON_INVALID = "This code can't be used on this order.";
const no = (error = COUPON_INVALID): DiscountResult => ({ valid: false, error });

export function evaluateDiscount(rule: DiscountRule, lines: DiscountLine[], customer: DiscountCustomer, now = new Date()): DiscountResult {
  if (!rule.isActive || rule.type === "BUY_X_GET_Y") return no();
  if ((rule.startsAt && rule.startsAt > now) || (rule.expiresAt && rule.expiresAt <= now)) return no();
  if (rule.usageLimitTotal !== null && rule.usageCount >= rule.usageLimitTotal) return no();
  if (rule.usageLimitPerCustomer !== null && (customer.earlierUses ?? 0) >= rule.usageLimitPerCustomer) return no("You have already used this code.");
  if (rule.customerEligibility === "SIGNED_IN" && !customer.signedIn) return no("Sign in to use this code.");
  if (rule.customerEligibility === "FIRST_ORDER" && (customer.earlierOrders ?? 0) > 0) return no("This code is for a first order only.");

  const targets = new Set(rule.targets.map((t) => `${t.targetType}:${t.targetId}`));
  const eligible = lines.map(
    (l) => rule.appliesTo === "ALL" || (rule.appliesTo === "PRODUCTS" ? targets.has(`PRODUCT:${l.productId}`) : l.collectionIds.some((id) => targets.has(`COLLECTION:${id}`)))
  );
  const base = lines.reduce((sum, l, i) => sum + (eligible[i] ? l.grossInPaise : 0), 0);
  if (base === 0) return no();
  const items = lines.reduce((sum, l) => sum + l.grossInPaise, 0);
  if (items < rule.minOrderInPaise) return no(`Add ${formatPaise(rule.minOrderInPaise - items)} more to use this code.`);

  if (rule.type === "FREE_SHIPPING") return { valid: true, amountInPaise: 0, freeShipping: true, eligible };
  const raw = rule.type === "PERCENT" ? Math.round((base * rule.value) / 100) : rule.value;
  return { valid: true, amountInPaise: Math.max(0, Math.min(base, raw, rule.maxDiscountInPaise || Infinity)), freeShipping: false, eligible };
}

/** "10% off up to ₹200 on orders over ₹999, once per customer" */
export function describeDiscount(d: Omit<DiscountRule, "code" | "isActive" | "isAutomatic" | "usageCount" | "targets">): string {
  const day = (date: Date) => date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
  const what = d.type === "PERCENT" ? `${d.value}% off` : d.type === "FREE_SHIPPING" ? "Free delivery" : `${formatPaise(d.value)} off`;
  const times = d.usageLimitPerCustomer === 1 ? ", once per customer" : d.usageLimitPerCustomer ? `, ${d.usageLimitPerCustomer} times per customer` : "";
  return [
    what,
    d.type === "PERCENT" && d.maxDiscountInPaise ? ` up to ${formatPaise(d.maxDiscountInPaise)}` : "",
    d.appliesTo === "PRODUCTS" ? " chosen products" : d.appliesTo === "COLLECTIONS" ? " chosen collections" : "",
    d.minOrderInPaise > 0 ? ` on orders of ${formatPaise(d.minOrderInPaise)} or more` : "",
    d.customerEligibility === "FIRST_ORDER" ? ", first order only" : d.customerEligibility === "SIGNED_IN" ? ", customers with an account" : "",
    times,
    d.startsAt ? `, from ${day(d.startsAt)}` : "",
    d.expiresAt ? `, until ${day(new Date(d.expiresAt.getTime() - 1))}` : "",
  ].join("");
}
