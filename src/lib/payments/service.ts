import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { restoreRedemptionTx } from "@/lib/discounts/redemptions";
import { convertReservationsAndDeductStockTx } from "@/lib/inventory";
import { queueOrderEmailsTx } from "@/lib/notifications/queue";
import { tryIssueInvoiceTx } from "@/lib/gst/invoices";
import { refreshPaymentStatusTx } from "@/lib/orders/payment-status";
import { addOrderEventTx, setOrderStatusTx, type Actor } from "@/lib/orders/service";
import type { GatewayStatusResult } from "@/lib/payments/types";

/**
 * The only way an order becomes paid. The return of the browser, the webhook and the scheduled check
 * all end here with what the PROVIDER said (PO-REC-01 to 03, AC-PAY-01, 02, 04, 05).
 */
export type PaymentOutcome =
  | "CONFIRMED"
  /** Nothing new: the same answer came before. */
  | "UNCHANGED"
  | "PENDING"
  | "FAILED"
  /** The money is real, but the order was closed or paid already. The merchant has to send it back. */
  | "SURPLUS"
  /** Another amount or currency than ordered. Never confirmed. */
  | "MISMATCH";

type Tx = Prisma.TransactionClient;

export async function applyPaymentResult(paymentId: string, result: GatewayStatusResult, source: "BROWSER" | "WEBHOOK" | "CHECK"): Promise<PaymentOutcome> {
  return prisma.$transaction(
    async (tx): Promise<PaymentOutcome> => {
      const found = await tx.payment.findUnique({ where: { id: paymentId }, select: { orderId: true } });
      if (!found?.orderId) return "UNCHANGED";
      // Order first, then payment: whoever comes second waits here and then sees the finished work.
      const [order] = await tx.$queryRaw<{ id: string; storeId: string; status: string }[]>`SELECT id, "storeId", status::text FROM "Order" WHERE id = ${found.orderId} FOR UPDATE`;
      const payment = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
      if (!order || payment.status === "SUCCESS") return "UNCHANGED";
      const actor: Actor = { type: source === "WEBHOOK" ? "WEBHOOK" : "SYSTEM" };
      const event = (type: string, message: string, metadata: Prisma.InputJsonValue) => addOrderEventTx(tx, order, { type, message, actor, metadata });

      if (result.status === "PENDING") {
        if (payment.status !== "INITIATED") return "PENDING";
        await tx.payment.update({ where: { id: paymentId }, data: { status: "PENDING" } });
        await refreshPaymentStatusTx(tx, order.id);
        return "PENDING";
      }

      if (result.status === "FAILED") {
        if (payment.status === "FAILED") return "UNCHANGED";
        // The order stays open and its stock stays held: the shopper may try again (SF-CHK-09).
        await tx.payment.update({
          where: { id: paymentId },
          data: { status: "FAILED", failureCode: result.failureCode ?? null, failureMessage: result.failureMessage?.slice(0, 300) ?? null, providerPaymentId: result.providerPaymentId ?? payment.providerPaymentId },
        });
        await event("PAYMENT_FAILED", `A payment try with ${payment.provider} did not go through.`, { paymentId, source, code: result.failureCode ?? null });
        await refreshPaymentStatusTx(tx, order.id);
        return "FAILED";
      }

      if (result.amountInPaise !== payment.amountInPaise || result.currency !== "INR") {
        if ((await tx.orderEvent.count({ where: { orderId: order.id, type: "PAYMENT_MISMATCH" } })) === 0) {
          await event("PAYMENT_MISMATCH", "The provider reported another amount or currency than ordered. The order was not confirmed. Please look at the payment in your provider account.", {
            paymentId, source, expectedInPaise: payment.amountInPaise, reportedInPaise: result.amountInPaise ?? null, currency: result.currency ?? null,
          });
        }
        return "MISMATCH";
      }

      const isSurplus = order.status !== "PENDING_PAYMENT";
      const now = new Date();
      await tx.payment.update({
        where: { id: paymentId },
        data: { status: "SUCCESS", isSurplus, verifiedAt: now, capturedAt: now, method: result.method ?? null, failureCode: null, failureMessage: null, providerPaymentId: result.providerPaymentId ?? payment.providerPaymentId },
      });
      if (isSurplus) {
        await event("LATE_PAYMENT_RECEIVED", "A payment arrived after this order was closed or paid. Please send the money back to the customer.", { paymentId, source, amountInPaise: payment.amountInPaise });
        await refreshPaymentStatusTx(tx, order.id);
        return "SURPLUS";
      }
      await confirmPaidOrderTx(tx, order, payment.provider ?? "", now, actor);
      return "CONFIRMED";
    },
    { maxWait: 15_000, timeout: 30_000 }
  );
}

async function confirmPaidOrderTx(tx: Tx, order: { id: string; storeId: string; status: string }, provider: string, paidAt: Date, actor: Actor): Promise<void> {
  await setOrderStatusTx(tx, order, "PAID", { actor, type: "PAYMENT_CONFIRMED", message: "Payment received.", data: { paymentMethod: provider, paidAt } });
  const missing = await convertReservationsAndDeductStockTx(tx, order.id);
  await restoreRedemptionTx(tx, order.id);
  // With enough stock the order is accepted at once; otherwise it waits in "Paid" for the merchant (PO-STK-02).
  if (missing.length === 0) await setOrderStatusTx(tx, { ...order, status: "PAID" }, "CONFIRMED", { actor, message: "Order confirmed." });
  else await queueOrderEmailsTx(tx, order, { type: "STOCK_SHORTFALL" });
  await refreshPaymentStatusTx(tx, order.id);
  await tryIssueInvoiceTx(tx, order.storeId, order.id);
}
