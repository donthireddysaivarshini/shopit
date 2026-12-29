import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { releaseDiscountTx, restoreRedemptionTx } from "@/lib/discounts/redemptions";
import { convertReservationsAndDeductStockTx, releaseOrderReservationsTx } from "@/lib/inventory";
import { buildPaymentAdapter, getDecryptedPaymentIntegration } from "@/lib/payments/integrations";
import type { PaymentProviderKey } from "@/lib/payments/types";

const ALLOWED_ROUTE_PROVIDERS = new Set(["razorpay", "phonepe", "cashfree", "mock"]);

export async function POST(
  request: Request,
  context: { params: Promise<{ provider: string; storeId: string }> }
) {
  const { provider: rawProvider, storeId } = await context.params;
  const providerSlug = rawProvider.toLowerCase();
  if (!ALLOWED_ROUTE_PROVIDERS.has(providerSlug)) {
    return NextResponse.json({ error: "Unsupported payment provider" }, { status: 404 });
  }
  if (providerSlug === "mock" && process.env.NODE_ENV === "production") {
    return NextResponse.json({ error: "Mock webhook disabled in production" }, { status: 404 });
  }

  const providerKey = providerSlug.toUpperCase() as PaymentProviderKey;
  const rawBody = await request.text();

  const integ = await getDecryptedPaymentIntegration(storeId, providerKey);
  if (!integ && providerKey !== "MOCK") {
    return NextResponse.json({ error: "Integration not configured for store" }, { status: 404 });
  }

  const adapter = buildPaymentAdapter(
    providerKey,
    integ?.credentials ?? {},
    integ?.row.isTestMode ?? true
  );
  const verified = await adapter.verifyWebhook({
    rawBody,
    headers: request.headers,
    webhookSecret: integ?.webhookSecret ?? null,
  });

  if (!verified) {
    return NextResponse.json({ error: "Invalid webhook signature or payload" }, { status: 401 });
  }

  const payment = await prisma.payment.findUnique({
    where: { merchantTransactionId: verified.merchantTransactionId },
  });
  if (!payment || !payment.orderId || (payment.storeId && payment.storeId !== storeId)) {
    return NextResponse.json({ error: "Unknown transaction for store" }, { status: 404 });
  }

  if (typeof verified.amountInPaise === "number" && verified.amountInPaise !== payment.amountInPaise) {
    await prisma.webhookEventLog.upsert({
      where: {
        provider_storeId_eventId: {
          provider: providerSlug,
          storeId,
          eventId: verified.eventId,
        },
      },
      create: {
        provider: providerSlug,
        storeId,
        eventId: verified.eventId,
        eventType: verified.eventType,
        status: "FAILED",
        payload: verified.raw as object,
        errorMessage: `Amount mismatch: expected ${payment.amountInPaise}, got ${verified.amountInPaise}`,
      },
      update: {
        status: "FAILED",
        errorMessage: `Amount mismatch: expected ${payment.amountInPaise}, got ${verified.amountInPaise}`,
      },
    });
    return NextResponse.json({ error: "Payment amount mismatch" }, { status: 400 });
  }

  const outcome = await prisma.$transaction(async (tx) => {
    const existingLog = await tx.webhookEventLog.findUnique({
      where: {
        provider_storeId_eventId: { provider: providerSlug, storeId, eventId: verified.eventId },
      },
    });
    if (existingLog?.status === "PROCESSED") {
      return { deduplicated: true as const };
    }

    await tx.webhookEventLog.upsert({
      where: {
        provider_storeId_eventId: { provider: providerSlug, storeId, eventId: verified.eventId },
      },
      create: {
        provider: providerSlug,
        storeId,
        eventId: verified.eventId,
        eventType: verified.eventType,
        status: "PROCESSING",
        payload: verified.raw as object,
      },
      update: { status: "PROCESSING" },
    });

    const nextPaymentStatus =
      verified.status === "COMPLETED" ? "SUCCESS" : verified.status === "FAILED" ? "FAILED" : "PENDING";

    const claimed = await tx.payment.updateMany({
      where: { id: payment.id, status: { in: ["INITIATED", "PENDING"] } },
      data: {
        status: nextPaymentStatus,
        storeId,
        provider: providerKey,
        providerOrderId: verified.providerOrderId ?? payment.providerOrderId,
        providerPaymentId: verified.providerPaymentId ?? payment.providerPaymentId,
        verifiedAt: verified.status === "COMPLETED" ? new Date() : null,
        rawResponse: verified.raw as object,
      },
    });

    if (claimed.count > 0) {
      if (verified.status === "COMPLETED") {
        const orderUpdate = await tx.order.updateMany({
          where: { id: payment.orderId!, storeId, status: "PENDING_PAYMENT" },
          data: { status: "PAID", paymentStatus: "PAID", paymentMethod: providerKey },
        });
        if (orderUpdate.count > 0) {
          await convertReservationsAndDeductStockTx(tx, payment.orderId!);
        await restoreRedemptionTx(tx, payment.orderId!);
          await tx.orderEvent.create({
            data: {
              orderId: payment.orderId!,
              storeId,
              type: "PAYMENT_CONFIRMED",
              fromStatus: "PENDING_PAYMENT",
              toStatus: "PAID",
              message: `Payment confirmed via ${providerKey}.`,
            },
          });
        }
      } else if (verified.status === "FAILED") {
        const failUpdate = await tx.order.updateMany({
          where: { id: payment.orderId!, storeId, status: "PENDING_PAYMENT" },
          data: { status: "FAILED", paymentStatus: "FAILED" },
        });
        await releaseOrderReservationsTx(tx, payment.orderId!);
        await releaseDiscountTx(tx, payment.orderId!);
        if (failUpdate.count > 0) {
          await tx.orderEvent.create({
            data: {
              orderId: payment.orderId!,
              storeId,
              type: "STATUS_CHANGED",
              fromStatus: "PENDING_PAYMENT",
              toStatus: "FAILED",
              message: `Payment failed via ${providerKey}.`,
            },
          });
        }
      }
    }

    await tx.webhookEventLog.update({
      where: {
        provider_storeId_eventId: { provider: providerSlug, storeId, eventId: verified.eventId },
      },
      data: { status: "PROCESSED", processedAt: new Date() },
    });

    return { deduplicated: claimed.count === 0 };
  }, { maxWait: 15_000, timeout: 30_000 });

  return NextResponse.json({ received: true, deduplicated: outcome.deduplicated });
}
