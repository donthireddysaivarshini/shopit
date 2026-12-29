import { effectiveTaxChoice, gstRateFor, type TaxChoice } from "@/lib/gst/tax-rules";

/**
 * The one calculator for bag, checkout, orders and manual orders (PAYMENT_AND_ORDER_WORKFLOWS §5).
 * Whole paise, prices include GST, no input or output. Everything adds up exactly (PO-TAX-02).
 */
export type TotalsLine = { unitPriceInPaise: number; quantity: number; tax: TaxChoice; discountable: boolean };
export type SellerTax = { chargesGst: boolean; stateCode: string | null; defaultTax: TaxChoice };
export type ShippingSettings = {
  flatInPaise: number;
  /** 0 means "not set", never "always free". */
  freeFromInPaise: number;
  rules: { minOrderInPaise: number; maxOrderInPaise: number | null; chargeInPaise: number; codAllowed: boolean }[];
};

/** Shares an amount by weight: rounded down, the rest to the largest remainders, then in line order. */
export function shareOut(amount: number, weights: number[]): number[] {
  const total = weights.reduce((a, b) => a + BigInt(b), BigInt(0));
  if (amount <= 0 || total === BigInt(0)) return weights.map(() => 0);
  const parts = weights.map((w, index) => ({ index, share: (BigInt(amount) * BigInt(w)) / total, rest: (BigInt(amount) * BigInt(w)) % total }));
  let left = BigInt(amount) - parts.reduce((a, p) => a + p.share, BigInt(0));
  for (const part of [...parts].sort((a, b) => (a.rest === b.rest ? a.index - b.index : a.rest > b.rest ? -1 : 1))) {
    if (left <= BigInt(0)) break;
    part.share += BigInt(1);
    left -= BigInt(1);
  }
  return parts.map((p) => Number(p.share));
}

/** The GST inside an amount that includes it. */
export const taxInside = (amountInPaise: number, ratePercent: number | null) => (ratePercent ? amountInPaise - Math.round((amountInPaise * 100) / (100 + ratePercent)) : 0);

export function splitTax(taxInPaise: number, sameState: boolean) {
  const cgstInPaise = sameState ? Math.floor(taxInPaise / 2) : 0;
  return { cgstInPaise, sgstInPaise: sameState ? taxInPaise - cgstInPaise : 0, igstInPaise: sameState ? 0 : taxInPaise };
}

export function splitTaxParts(parts: number[], sameState: boolean) {
  const sum = { cgstInPaise: 0, sgstInPaise: 0, igstInPaise: 0 };
  for (const part of parts.map((p) => splitTax(p, sameState))) for (const key of Object.keys(sum) as (keyof typeof sum)[]) sum[key] += part[key];
  return sum;
}

/** Delivery for an item total after discounts. The first match wins (SHIPPING §2). */
export function shippingFor(itemsInPaise: number, settings: ShippingSettings, freeByDiscount = false): { chargeInPaise: number; codAllowed: boolean } {
  const rule = settings.rules.find((r) => itemsInPaise >= r.minOrderInPaise && (r.maxOrderInPaise === null || itemsInPaise <= r.maxOrderInPaise));
  const codAllowed = rule?.codAllowed ?? true;
  if (freeByDiscount) return { chargeInPaise: 0, codAllowed };
  if (rule) return { chargeInPaise: rule.chargeInPaise, codAllowed };
  return { chargeInPaise: settings.freeFromInPaise > 0 && itemsInPaise >= settings.freeFromInPaise ? 0 : settings.flatInPaise, codAllowed };
}

/** How much more brings free delivery; null when nothing is promised or it is free already. */
export function missingForFreeShipping(itemsInPaise: number, settings: ShippingSettings): number | null {
  const goal = settings.freeFromInPaise;
  if (goal <= 0 || itemsInPaise >= goal || shippingFor(itemsInPaise, settings).chargeInPaise === 0 || shippingFor(goal, settings).chargeInPaise > 0) return null;
  return goal - itemsInPaise;
}

/** Tax inside delivery and COD fee: they follow the goods, shared by value (assumption, §5.2 step 9). */
export function chargesByRate(chargesInPaise: number, lines: { netInPaise: number; ratePercent: number | null }[]): { ratePercent: number; amountInPaise: number; taxInPaise: number }[] {
  const weights = lines.some((l) => l.netInPaise > 0) ? lines.map((l) => l.netInPaise) : lines.map(() => 1);
  const byRate = new Map<number, { amountInPaise: number; taxInPaise: number }>();
  shareOut(chargesInPaise, weights).forEach((amount, i) => {
    if (amount === 0) return;
    const rate = lines[i].ratePercent ?? 0;
    const sum = byRate.get(rate) ?? { amountInPaise: 0, taxInPaise: 0 };
    byRate.set(rate, { amountInPaise: sum.amountInPaise + amount, taxInPaise: sum.taxInPaise + taxInside(amount, rate) });
  });
  return [...byRate].sort((a, b) => a[0] - b[0]).map(([ratePercent, sums]) => ({ ratePercent, ...sums }));
}

export function computeTotals(input: {
  lines: TotalsLine[];
  discountInPaise: number;
  freeShippingByDiscount?: boolean;
  shipping: ShippingSettings;
  codFeeInPaise: number;
  seller: SellerTax;
  at: Date;
}) {
  const gross = input.lines.map((l) => l.unitPriceInPaise * l.quantity);
  const eligible = gross.map((g, i) => (input.lines[i].discountable ? g : 0));
  const itemsInPaise = gross.reduce((a, b) => a + b, 0);
  const discountInPaise = Math.max(0, Math.min(input.discountInPaise, eligible.reduce((a, b) => a + b, 0)));
  const discounts = shareOut(discountInPaise, eligible);

  const lines = input.lines.map((line, i) => {
    const netInPaise = gross[i] - discounts[i];
    const choice = effectiveTaxChoice(line.tax, input.seller.defaultTax);
    // A seller without GST has rate 0. A seller with GST and no chosen rate has "unknown", not a guess.
    const ratePercent = input.seller.chargesGst ? gstRateFor(choice, netInPaise / line.quantity, input.at) : 0;
    return { grossInPaise: gross[i], discountInPaise: discounts[i], netInPaise, ratePercent, taxInPaise: taxInside(netInPaise, ratePercent) };
  });
  const netInPaise = itemsInPaise - discountInPaise;
  const { chargeInPaise: shippingInPaise } = shippingFor(netInPaise, input.shipping, input.freeShippingByDiscount);
  /** One entry per line of the invoice; CGST and SGST are split per entry, so checkout and invoice agree. */
  const taxParts = [...lines, ...chargesByRate(shippingInPaise + input.codFeeInPaise, lines)].map((l) => l.taxInPaise);

  return {
    lines,
    itemsInPaise,
    discountInPaise,
    shippingInPaise,
    codFeeInPaise: input.codFeeInPaise,
    taxParts,
    taxInPaise: taxParts.reduce((a, b) => a + b, 0),
    totalInPaise: netInPaise + shippingInPaise + input.codFeeInPaise,
  };
}
export type Totals = ReturnType<typeof computeTotals>;
