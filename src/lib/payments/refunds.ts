import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { refreshPaymentStatusTx } from "@/lib/orders/payment-status";
import { bookRefundTx } from "@/lib/gst/invoices";
import { formatPaise } from "@/lib/money";
import type { ReturnedPieces } from "@/lib/orders/refund-lines";
import { addOrderEventTx, settleReturnsTx, type Actor } from "@/lib/orders/service";
import { loadGateway } from "@/lib/payments/attempts";
import { reportRefusedKeys } from "@/lib/payments/health";
import { GatewayAuthError, GatewayRejectedError } from "@/lib/payments/http";
import type { GatewayRefundResult } from "@/lib/payments/types";

/** A reason the merchant can act on. */
export class RefundError extends Error {}

type RefundInput = {
  storeId: string; orderId: string; amountInPaise: number; reason: string; method: "GATEWAY" | "MANUAL"; manualReference?: string | null;
  /** Made when the dialog opens, so two clicks are one refund. */
  key: string; actorUserId: string | null;
  /** Which pieces the money is for; the credit note names them. */
  items?: ReturnedPieces; returnRequestId?: string;
  /** Only this payment, when the order has several. */
  paymentId?: string;
};
export type RefundView = { refundId: string; status: "PENDING" | "PROCESSED" | "FAILED"; message: string };


const inUse = { in: ["PENDING", "PROCESSED"] };

/** Payments that still hold money of the customer; surplus money first, because it has to go back anyway. */
export async function refundablePayments(tx: Prisma.TransactionClient | typeof prisma, storeId: string, orderId: string) {
  const payments = await tx.payment.findMany({ where: { storeId, orderId, status: "SUCCESS" }, orderBy: [{ isSurplus: "desc" }, { createdAt: "asc" }], include: { refunds: { where: { status: inUse } } } });
  return payments.map((p) => ({ ...p, leftInPaise: p.amountInPaise - p.refunds.reduce((sum, r) => sum + r.amountInPaise, 0) })).filter((p) => p.leftInPaise > 0);
}

/**
 * Full or partial refund (§6 g, h). The row is written before the provider is called, and it only says
 * "processed" when the provider did, or when staff recorded a bank reference (AC-PAY-03).
 */
export async function refundOrder(input: RefundInput): Promise<RefundView> {
  const { storeId, orderId, amountInPaise, method } = input;
  const idempotencyKey = `rf_${input.key}`;
  const refund = await prisma.$transaction(async (tx) => {
    const [order] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Order" WHERE id = ${orderId} AND "storeId" = ${storeId} FOR UPDATE`;
    if (!order) throw new RefundError("Order not found.");
    const same = await tx.refund.findUnique({ where: { idempotencyKey } });
    if (same) return same.orderId === orderId ? same : fail("This refund belongs to another order.");
    const payments = (await refundablePayments(tx, storeId, orderId)).filter((p) => !input.paymentId || p.id === input.paymentId);
    if (payments.length === 0) return fail("No captured payment found for this order.");
    const payment = payments.find((p) => p.leftInPaise >= amountInPaise);
    if (!payment) return fail(`Refund exceeds remaining refundable balance (₹${(Math.max(...payments.map((p) => p.leftInPaise)) / 100).toFixed(2)}).`);
    const provider = payment.provider ?? "MANUAL";
    if (method === "GATEWAY" && ["COD", "MANUAL"].includes(provider)) return fail("This money did not come through a gateway. Send it back yourself and record the reference.");
    const now = new Date();
    const row = await tx.refund.create({
      data: {
        storeId, orderId, paymentId: payment.id, amountInPaise, reason: input.reason, provider, method, idempotencyKey, createdByUserId: input.actorUserId, returnRequestId: input.returnRequestId ?? null,
        ...(method === "MANUAL" ? { status: "PROCESSED", processedAt: now, manualReference: input.manualReference } : { status: "PENDING" }),
      },
    });
    const actor: Actor = input.actorUserId ? { type: "STAFF", userId: input.actorUserId } : { type: "CUSTOMER" };
    await addOrderEventTx(tx, { id: orderId, storeId }, { type: "REFUND_INITIATED", message: `Refund of ${formatPaise(amountInPaise)} started.`, actor, visible: method === "GATEWAY", metadata: { refundId: row.id, method, items: input.items ?? [] } });
    if (method === "MANUAL") await finishRefundTx(tx, row, `Refund of ${formatPaise(amountInPaise)} sent, reference ${input.manualReference}.`, actor);
    return row;
  }, { maxWait: 15_000, timeout: 30_000 });
  if (refund.status === "PENDING" && !refund.providerRefundId) await sendRefund(refund.id);
  return view(refund.id);
}
const fail = (message: string): never => {
  throw new RefundError(message);
};

/** The money is back at the customer: book it on the lines, write the credit note, finish the return. */
async function finishRefundTx(tx: Prisma.TransactionClient, refund: { id: string; storeId: string; orderId: string; paymentId: string; amountInPaise: number; reason: string | null; returnRequestId: string | null }, message: string, actor: Actor): Promise<void> {
  const { id: refundId, storeId, orderId, amountInPaise } = refund;
  await addOrderEventTx(tx, { id: orderId, storeId }, { type: "REFUNDED", message, actor, visible: true, metadata: { refundId } });
  await refreshPaymentStatusTx(tx, orderId);
  const payment = await tx.payment.findUniqueOrThrow({ where: { id: refund.paymentId }, select: { isSurplus: true } });
  if (payment.isSurplus) return; // paid twice or too late: it was never part of the order
  const started = await tx.orderEvent.findFirst({ where: { orderId, type: "REFUND_INITIATED", metadata: { path: ["refundId"], equals: refundId } }, select: { metadata: true } });
  const items = (started?.metadata as { items?: ReturnedPieces } | null)?.items;
  await bookRefundTx(tx, { storeId, orderId, refundId, amountInPaise, items, reason: refund.reason ?? "Refund", actor });
  if (!refund.returnRequestId) return;
  const { count } = await tx.returnRequest.updateMany({ where: { id: refund.returnRequestId, storeId, status: "RECEIVED" }, data: { status: "REFUNDED", resolvedAt: new Date() } });
  if (count > 0) await settleReturnsTx(tx, storeId, orderId, actor);
}

/** Sends it to the provider. After a timeout the same key goes out again, so money is sent back once. */
async function sendRefund(refundId: string): Promise<boolean> {
  const refund = await prisma.refund.findUniqueOrThrow({ where: { id: refundId }, include: { payment: true } });
  const gateway = await loadGateway(refund.storeId, refund.provider);
  if (!gateway) {
    await applyRefundResult(refundId, { providerRefundId: "", status: "FAILED" }, `${refund.provider} is not connected any more.`);
    return true;
  }
  try {
    await applyRefundResult(refundId, await gateway.adapter.refund({
      providerPaymentId: refund.payment.providerPaymentId, merchantTransactionId: refund.payment.merchantTransactionId, amountInPaise: refund.amountInPaise, idempotencyKey: refund.idempotencyKey, reason: refund.reason ?? undefined,
    }));
    return true;
  } catch (err) {
    console.error(`[payments] refund ${refundId}:`, err instanceof Error ? err.message : "unknown error");
    if (err instanceof GatewayAuthError) await reportRefusedKeys(refund.storeId, refund.provider);
    if (!(err instanceof GatewayAuthError) && !(err instanceof GatewayRejectedError)) return false; // unknown: stays pending
    await applyRefundResult(refundId, { providerRefundId: "", status: "FAILED" }, err instanceof GatewayAuthError ? "The provider refused your keys." : "The provider refused this refund. Is there enough balance in your provider account?");
    return true;
  }
}

export async function applyRefundResult(refundId: string, result: GatewayRefundResult, failureMessage?: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const found = await tx.refund.findUniqueOrThrow({ where: { id: refundId }, select: { orderId: true, storeId: true } });
    await tx.$executeRaw`SELECT 1 FROM "Order" WHERE id = ${found.orderId} FOR UPDATE`;
    const refund = await tx.refund.findUniqueOrThrow({ where: { id: refundId } });
    if (refund.status !== "PENDING") return; // final (PO-STAT-08)
    await tx.refund.update({
      where: { id: refundId },
      data: { status: result.status, providerRefundId: result.providerRefundId || refund.providerRefundId, processedAt: result.status === "PROCESSED" ? new Date() : null, failureMessage: result.status === "FAILED" ? (failureMessage ?? "The provider could not send the money back.") : null },
    });
    if (result.status === "PENDING") return;
    if (result.status === "PROCESSED") await finishRefundTx(tx, refund, `Refund of ${formatPaise(refund.amountInPaise)} sent back.`, { type: "SYSTEM" });
    else await addOrderEventTx(tx, { id: found.orderId, storeId: found.storeId }, { type: "REFUND_FAILED", message: `Refund of ${formatPaise(refund.amountInPaise)} failed.`, metadata: { refundId } });
    await refreshPaymentStatusTx(tx, found.orderId);
  });
}

/** Asks for the state of a waiting refund, or sends it again when the provider never answered. False: could not ask. */
export async function checkRefund(refundId: string): Promise<boolean> {
  const refund = await prisma.refund.findUnique({ where: { id: refundId } });
  if (!refund || refund.status !== "PENDING") return true;
  if (!refund.providerRefundId) return sendRefund(refundId);
  try {
    const gateway = await loadGateway(refund.storeId, refund.provider);
    if (!gateway) return false;
    await applyRefundResult(refundId, await gateway.adapter.fetchRefund({ providerRefundId: refund.providerRefundId, idempotencyKey: refund.idempotencyKey }));
    return true;
  } catch (err) {
    console.error(`[payments] refund check ${refundId}:`, err instanceof Error ? err.message : "unknown error");
    return false;
  }
}

async function view(refundId: string): Promise<RefundView> {
  const refund = await prisma.refund.findUniqueOrThrow({ where: { id: refundId } });
  const status = refund.status as RefundView["status"];
  return { refundId, status, message: status === "PROCESSED" ? "The refund is done." : status === "FAILED" ? (refund.failureMessage ?? "The refund failed.") : "The provider is working on the refund. We check it for you and show the result here." };
}
