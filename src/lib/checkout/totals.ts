import { createHash } from "node:crypto";

export type CheckoutLineInput = {
  unitPriceInPaise: number;
  quantity: number;
  gstRatePercent: number;
};

export type CheckoutTotalsResult = {
  subtotalInPaise: number;
  discountInPaise: number;
  shippingInPaise: number;
  taxableValueInPaise: number;
  cgstInPaise: number;
  sgstInPaise: number;
  igstInPaise: number;
  totalTaxInPaise: number;
  grandTotalInPaise: number;
  freeShippingUnlocked: boolean;
  amountToFreeShippingInPaise: number;
};

/**
 * Authoritative server-side checkout total calculator in integer paise (AC-CHK-01).
 * Assumes MRP/listing prices are GST-inclusive (standard Indian D2C pricing).
 */
export function computeCheckoutTotals(input: {
  lines: CheckoutLineInput[];
  discountInPaise?: number;
  flatShippingInPaise: number;
  freeShippingThresholdInPaise: number;
  isInterState: boolean;
}): CheckoutTotalsResult {
  let subtotalInPaise = 0;
  for (const line of input.lines) {
    if (!Number.isFinite(line.unitPriceInPaise) || line.unitPriceInPaise < 0) continue;
    if (!Number.isFinite(line.quantity) || line.quantity <= 0) continue;
    subtotalInPaise += Math.round(line.unitPriceInPaise) * Math.floor(line.quantity);
  }

  const rawDiscount = Math.max(0, Math.round(input.discountInPaise ?? 0));
  const discountInPaise = Math.min(subtotalInPaise, rawDiscount);
  const discountedSubtotal = subtotalInPaise - discountInPaise;

  const threshold = Math.max(0, Math.round(input.freeShippingThresholdInPaise));
  const freeShippingUnlocked = threshold > 0 ? discountedSubtotal >= threshold : true;
  const shippingInPaise =
    discountedSubtotal === 0 || freeShippingUnlocked
      ? 0
      : Math.max(0, Math.round(input.flatShippingInPaise));
  const amountToFreeShippingInPaise = freeShippingUnlocked
    ? 0
    : Math.max(0, threshold - discountedSubtotal);

  // Proportional GST extraction across lines after discount.
  const discountRatio = subtotalInPaise > 0 ? discountedSubtotal / subtotalInPaise : 0;
  let totalTaxInPaise = 0;
  for (const line of input.lines) {
    if (line.unitPriceInPaise <= 0 || line.quantity <= 0 || line.gstRatePercent <= 0) continue;
    const lineGross = Math.round(line.unitPriceInPaise) * Math.floor(line.quantity) * discountRatio;
    const lineTax = lineGross - lineGross / (1 + line.gstRatePercent / 100);
    totalTaxInPaise += Math.round(lineTax);
  }

  const taxableValueInPaise = Math.max(0, discountedSubtotal - totalTaxInPaise);
  const igstInPaise = input.isInterState ? totalTaxInPaise : 0;
  const cgstInPaise = input.isInterState ? 0 : Math.floor(totalTaxInPaise / 2);
  const sgstInPaise = input.isInterState ? 0 : totalTaxInPaise - cgstInPaise;
  const grandTotalInPaise = Math.max(0, discountedSubtotal + shippingInPaise);

  return {
    subtotalInPaise,
    discountInPaise,
    shippingInPaise,
    taxableValueInPaise,
    cgstInPaise,
    sgstInPaise,
    igstInPaise,
    totalTaxInPaise,
    grandTotalInPaise,
    freeShippingUnlocked,
    amountToFreeShippingInPaise,
  };
}

/**
 * Produces a deterministic checkout idempotency key so duplicate submits
 * produce at most one order (AC-CHK-02).
 */
export function buildCheckoutIdempotencyKey(input: {
  storeId: string;
  cartFingerprint: string;
  clientNonce: string;
}): string {
  return createHash("sha256")
    .update(`${input.storeId}|${input.cartFingerprint}|${input.clientNonce}`)
    .digest("hex");
}
