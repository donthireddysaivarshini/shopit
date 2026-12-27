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

/**
 * Verifies that an append-only StockMovement ledger reconciles with the
 * live inventory count (ADR-016).
 */
export function reconcileStockFromLedger(input: {
  initialQty: number;
  movements: Array<{ delta: number }>;
  currentInventory: number;
}): { valid: boolean; computedQty: number; drift: number } {
  const computedQty = input.movements.reduce((acc, m) => acc + Math.trunc(m.delta), Math.trunc(input.initialQty));
  const drift = Math.trunc(input.currentInventory) - computedQty;
  return { valid: drift === 0 && computedQty >= 0, computedQty, drift };
}
