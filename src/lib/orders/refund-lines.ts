import { shareOut } from "@/lib/checkout/totals";

/** Shares refunds over the lines of an order, so that a credit note is exact (PAYMENT_AND_ORDER_WORKFLOWS §6 h). */
export type RefundableLine = {
  /** Null for delivery and handling. */
  orderItemId: string | null;
  quantity: number; netInPaise: number; refundedInPaise: number;
};
export type ReturnedPieces = { orderItemId: string; quantity: number }[];

const left = (l: RefundableLine) => Math.max(0, l.netInPaise - l.refundedInPaise);

/** What some pieces of a line are worth. The last pieces take the paise that do not divide. */
export function piecesValue(line: RefundableLine, pieces: number): number {
  if (pieces >= line.quantity) return left(line);
  const value = Math.min(left(line), Math.floor(line.netInPaise / line.quantity) * pieces);
  return left(line) - value < line.quantity ? left(line) : value;
}

export const itemsValue = (lines: RefundableLine[], items: ReturnedPieces): number =>
  items.reduce((sum, i) => {
    const line = lines.find((l) => l.orderItemId === i.orderItemId);
    return sum + (line ? piecesValue(line, i.quantity) : 0);
  }, 0);

/** One amount per line; together always exactly `amount`, and never more than is left on a line. */
export function allocateRefund(lines: RefundableLine[], amount: number, items: ReturnedPieces = []): number[] {
  const wanted = lines.map((l) => {
    const item = l.orderItemId && items.find((i) => i.orderItemId === l.orderItemId);
    return item ? piecesValue(l, item.quantity) : 0;
  });
  const sum = wanted.reduce((a, b) => a + b, 0);
  if (sum >= amount) return shareOut(amount, wanted);
  // Chosen pieces first, then delivery when pieces were chosen, then everything that is left.
  let rest = amount - sum;
  const out = [...wanted];
  const spread = (over: number[]) => {
    const total = over.reduce((a, b) => a + b, 0);
    const part = Math.min(rest, total);
    shareOut(part, over).forEach((v, i) => (out[i] += v));
    rest -= part;
  };
  if (items.length > 0) spread(lines.map((l) => (l.orderItemId === null ? left(l) : 0)));
  spread(lines.map((l, i) => left(l) - out[i]));
  if (rest > 0) throw new Error("The refund is larger than the order.");
  return out;
}
