export const STOCK_MOVEMENT_REASONS = [
  "INITIAL",
  "RESTOCK",
  "SALE",
  "RETURN",
  "CANCEL_RESTOCK",
  "MANUAL_ADJUSTMENT",
] as const;

export type StockMovementReason = (typeof STOCK_MOVEMENT_REASONS)[number];

export type StockMovementEntry = {
  previousQty: number;
  nextQty: number;
  delta: number;
  reason: StockMovementReason;
};

export function computeStockMovementDelta(input: {
  previousQty: number;
  nextQty: number;
  reason: StockMovementReason;
}): StockMovementEntry | null {
  const prev = Math.max(0, Math.floor(input.previousQty));
  const next = Math.max(0, Math.floor(input.nextQty));
  const delta = next - prev;
  if (delta === 0) return null;
  return {
    previousQty: prev,
    nextQty: next,
    delta,
    reason: input.reason,
  };
}
