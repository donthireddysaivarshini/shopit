import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { verifyWebhookSignature, decodeWebhookPayload } from "@/lib/phonepe/client";
import { releaseDiscountTx, restoreRedemptionTx } from "@/lib/discounts/redemptions";
import { convertReservationsAndDeductStockTx, releaseOrderReservationsTx } from "@/lib/inventory";

const orderWebhookSchema = z.object({
  data: z.object({
    merchantTransactionId: z.string().min(1),
    transactionId: z.string().optional(),
    amount: z.number().int().nonnegative().optional(),
    state: z.enum(["COMPLETED", "FAILED", "PENDING"]),
  }),
});

export async function POST(request: Request) {
  let body: { response?: unknown };
  try {
    body = (await request.json()) as { response?: unknown };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (typeof body?.response !== "string" || !body.response) {
    return NextResponse.json({ error: "Missing response payload" }, { status: 400 });
  }

  const xVerify = request.headers.get("X-VERIFY");
  if (!verifyWebhookSignature(body.response, xVerify)) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }

  let decodedRaw: unknown;
  try {
    decodedRaw = decodeWebhookPayload(body.response);
  } catch {
    return NextResponse.json({ error: "Malformed encoded payload" }, { status: 400 });
  }

  const parsed = orderWebhookSchema.safeParse(decodedRaw);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid webhook data shape" }, { status: 400 });
  }

  const { merchantTransactionId, transactionId, amount, state } = parsed.data.data;

  const payment = await prisma.payment.findUnique({ where: { merchantTransactionId } });
  if (!payment || !payment.orderId) {
    return NextResponse.json({ error: "Unknown transaction" }, { status: 404 });
  }

  if (typeof amount === "number" && amount !== payment.amountInPaise) {
    return NextResponse.json({ error: "Payment amount mismatch" }, { status: 400 });
  }

  const nextPaymentStatus = state === "COMPLETED" ? "SUCCESS" : state === "FAILED" ? "FAILED" : "PENDING";

  const outcome = await prisma.$transaction(async (tx) => {
    // Claim transition atomically so replayed webhooks never re-process terminal payments.
    const claimed = await tx.payment.updateMany({
      where: { id: payment.id, status: { in: ["INITIATED", "PENDING"] } },
      data: {
        status: nextPaymentStatus,
        phonepeTransactionId: transactionId,
        rawResponse: decodedRaw as object,
      },
    });

    if (claimed.count === 0) {
      return { deduplicated: true as const };
    }

    if (state === "COMPLETED") {
      const orderUpdate = await tx.order.updateMany({
        where: { id: payment.orderId!, status: "PENDING_PAYMENT" },
        data: { status: "PAID", paymentStatus: "PAID" },
      });

      if (orderUpdate.count > 0) {
        await convertReservationsAndDeductStockTx(tx, payment.orderId!);
        await restoreRedemptionTx(tx, payment.orderId!);
        const ord = await tx.order.findUnique({ where: { id: payment.orderId! }, select: { storeId: true } });
        if (ord) {
          await tx.orderEvent.create({
            data: {
              orderId: payment.orderId!,
              storeId: ord.storeId,
              type: "PAYMENT_CONFIRMED",
              fromStatus: "PENDING_PAYMENT",
              toStatus: "PAID",
              message: "Payment confirmed via PhonePe.",
            },
          });
        }
      }
    } else if (state === "FAILED") {
      const failUpdate = await tx.order.updateMany({
        where: { id: payment.orderId!, status: "PENDING_PAYMENT" },
        data: { status: "FAILED", paymentStatus: "FAILED" },
      });
      await releaseOrderReservationsTx(tx, payment.orderId!);
        await releaseDiscountTx(tx, payment.orderId!);
      if (failUpdate.count > 0) {
        const ord = await tx.order.findUnique({ where: { id: payment.orderId! }, select: { storeId: true } });
        if (ord) {
          await tx.orderEvent.create({
            data: {
              orderId: payment.orderId!,
              storeId: ord.storeId,
              type: "STATUS_CHANGED",
              fromStatus: "PENDING_PAYMENT",
              toStatus: "FAILED",
              message: "Payment failed via PhonePe.",
            },
          });
        }
      }
    }

    return { deduplicated: false as const };
  });

  return NextResponse.json({ received: true, deduplicated: outcome.deduplicated });
}
