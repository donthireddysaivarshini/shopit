/**
 * Strict tracking ID validation prevents script injection when merchants enter
 * analytics IDs through the dashboard (AC-INT-01, AC-SEC-01).
 */
export function isValidGa4MeasurementId(raw: string): boolean {
  return /^G-[A-Z0-9]{6,12}$/.test(raw.trim().toUpperCase());
}

export function isValidMetaPixelId(raw: string): boolean {
  return /^\d{10,20}$/.test(raw.trim());
}

/**
 * Produces a stable deduplication key so GA4 / Meta Conversions API record
 * exactly one purchase event per completed order (AC-INT-01).
 */
export function buildPurchaseEventDedupeKey(input: {
  storeId: string;
  orderId: string;
}): string {
  return `purchase:${input.storeId.trim()}:${input.orderId.trim()}`;
}
