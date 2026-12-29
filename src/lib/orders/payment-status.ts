import type { Prisma } from "@/generated/prisma/client";

/** Order.paymentStatus is always worked out from the payments and refunds, never set by hand (PO-STAT-03). */
export type OrderPaymentStatus = "UNPAID" | "PENDING" | "PAID" | "PARTIALLY_REFUNDED" | "REFUNDED" | "FAILED" | "COD_PENDING" | "COD_COLLECTED";

export type PaymentFacts = {
  orderStatus: string;
  paymentMethod: string;
  payments: { status: string; amountInPaise: number; isSurplus: boolean; provider: string | null; providerOrderId: string | null; refunds: { status: string; amountInPaise: number }[] }[];
};

/** The first rule that fits wins (PAYMENT_AND_ORDER_WORKFLOWS §2.4). Money for a closed or paid order is left out. */
export function derivePaymentStatus({ orderStatus, paymentMethod, payments: all }: PaymentFacts): OrderPaymentStatus {
  const payments = all.filter((p) => !p.isSurplus);
  const received = payments.filter((p) => p.status === "SUCCESS");
  const paid = received.reduce((sum, p) => sum + p.amountInPaise, 0);
  const refunded = received.flatMap((p) => p.refunds).reduce((sum, r) => sum + (r.status === "PROCESSED" ? r.amountInPaise : 0), 0);
  if (refunded > 0) return refunded >= paid ? "REFUNDED" : "PARTIALLY_REFUNDED";
  if (paymentMethod === "COD") return received.some((p) => p.provider === "COD") ? "COD_COLLECTED" : received.length > 0 ? "PAID" : ["CANCELLED", "FAILED"].includes(orderStatus) ? "UNPAID" : "COD_PENDING";
  if (received.length > 0) return "PAID";
  if (payments.some((p) => ["INITIATED", "PENDING"].includes(p.status) && p.providerOrderId)) return "PENDING";
  if (payments.length > 0 && payments.every((p) => p.status === "FAILED")) return "FAILED";
  return "UNPAID";
}

/** Call after every change of a payment or refund, with the order row locked. */
export async function refreshPaymentStatusTx(tx: Prisma.TransactionClient, orderId: string): Promise<OrderPaymentStatus> {
  const order = await tx.order.findUniqueOrThrow({
    where: { id: orderId },
    select: { status: true, paymentMethod: true, payments: { select: { status: true, amountInPaise: true, isSurplus: true, provider: true, providerOrderId: true, refunds: { select: { status: true, amountInPaise: true } } } } },
  });
  const paymentStatus = derivePaymentStatus({ orderStatus: order.status, paymentMethod: order.paymentMethod, payments: order.payments });
  await tx.order.update({ where: { id: orderId }, data: { paymentStatus } });
  return paymentStatus;
}
