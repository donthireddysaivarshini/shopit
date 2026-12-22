import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { verifyRazorpaySignature, getRazorpayWebhookSecret } from "@/lib/billing/provider";
import { computeSaasGstBreakdown } from "@/lib/entitlements";
import { logActivity } from "@/lib/audit";

const razorpayBillingWebhookSchema = z.object({
  event: z.enum([
    "subscription.activated",
    "subscription.charged",
    "subscription.pending",
    "invoice.payment_failed",
    "subscription.halted",
    "subscription.cancelled",
  ]),
  payload: z.object({
    subscription: z.object({
      entity: z.object({
        id: z.string().min(1),
        notes: z
          .object({
            storeId: z.string().optional(),
            subscriptionId: z.string().optional(),
          })
          .optional(),
      }),
    }),
    payment: z
      .object({
        entity: z.object({
          id: z.string().min(1),
          amount: z.number().int().nonnegative().optional(),
        }),
      })
      .optional(),
  }),
});

const MONTH_MS = 30 * 24 * 60 * 60 * 1000;
const YEAR_MS = 365 * 24 * 60 * 60 * 1000;
const GRACE_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

export async function POST(request: Request) {
  // Raw body MUST be read verbatim for HMAC-SHA256 verification
  const rawBody = await request.text();
  const signature = request.headers.get("x-razorpay-signature");

  if (!verifyRazorpaySignature(rawBody, signature, getRazorpayWebhookSecret())) {
    return NextResponse.json({ error: "Invalid webhook signature" }, { status: 400 });
  }

  let jsonBody: unknown;
  try {
    jsonBody = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = razorpayBillingWebhookSchema.safeParse(jsonBody);
  if (!parsed.success) {
    return NextResponse.json({ error: "Unsupported or invalid webhook payload" }, { status: 400 });
  }

  const { event, payload } = parsed.data;
  const providerSubId = payload.subscription.entity.id;
  const paymentEntityId = payload.payment?.entity.id;
  const eventId =
    request.headers.get("x-razorpay-event-id") ||
    `${event}:${providerSubId}:${paymentEntityId ?? "none"}`;

  const subscription = await prisma.subscription.findFirst({
    where: {
      OR: [
        { providerSubscriptionId: providerSubId },
        ...(payload.subscription.entity.notes?.subscriptionId
          ? [{ id: payload.subscription.entity.notes.subscriptionId }]
          : []),
      ],
    },
    include: {
      plan: true,
      store: { include: { profile: true } },
    },
  });

  if (!subscription) {
    return NextResponse.json({ error: "Subscription not found" }, { status: 404 });
  }

  const outcome = await prisma.$transaction(async (tx) => {
    const existingLog = await tx.webhookEventLog.findUnique({
      where: {
        provider_storeId_eventId: {
          provider: "razorpay",
          storeId: subscription.storeId,
          eventId,
        },
      },
    });
    if (existingLog?.status === "PROCESSED") {
      return { deduplicated: true as const };
    }

    await tx.webhookEventLog.upsert({
      where: {
        provider_storeId_eventId: {
          provider: "razorpay",
          storeId: subscription.storeId,
          eventId,
        },
      },
      create: {
        provider: "razorpay",
        storeId: subscription.storeId,
        eventId,
        eventType: event,
        status: "PROCESSING",
        payload: jsonBody as object,
      },
      update: { status: "PROCESSING" },
    });

    const now = new Date();

    if (event === "subscription.activated" || event === "subscription.charged") {
      const pendingPayment = await tx.payment.findUnique({
        where: { merchantTransactionId: `sub_${subscription.id}_pending` },
      });
      const meta = (pendingPayment?.rawResponse as {
        targetPlanId?: string;
        billingCycle?: string;
        couponCode?: string | null;
        discountInPaise?: number;
        baseAmountInPaise?: number;
      } | null) ?? {};

      const targetPlanId = meta.targetPlanId ?? subscription.planId;
      const targetPlan =
        targetPlanId === subscription.planId
          ? subscription.plan
          : await tx.plan.findUnique({ where: { id: targetPlanId } });

      const billingCycle = meta.billingCycle === "YEARLY" ? "YEARLY" : subscription.billingCycle || "MONTHLY";
      const baseAmount =
        meta.baseAmountInPaise ??
        (billingCycle === "YEARLY" && targetPlan && targetPlan.yearlyPriceInPaise > 0
          ? targetPlan.yearlyPriceInPaise
          : (targetPlan?.priceInPaise ?? subscription.plan.priceInPaise));
      const discountInPaise = meta.discountInPaise ?? 0;
      const subtotalInPaise = Math.max(100, baseAmount - discountInPaise);

      const expectedPaymentAmount = payload.payment?.entity.amount;
      if (expectedPaymentAmount !== undefined && expectedPaymentAmount !== subtotalInPaise) {
        await tx.webhookEventLog.update({
          where: {
            provider_storeId_eventId: { provider: "razorpay", storeId: subscription.storeId, eventId },
          },
          data: { status: "FAILED", errorMessage: "Amount mismatch" },
        });
        return { deduplicated: false as const, error: "Subscription payment amount mismatch" };
      }

      const periodDurationMs = billingCycle === "YEARLY" ? YEAR_MS : MONTH_MS;
      const nextPeriodEnd = new Date(now.getTime() + periodDurationMs);

      await tx.subscription.update({
        where: { id: subscription.id },
        data: {
          planId: targetPlanId,
          billingCycle,
          status: "ACTIVE",
          graceEndsAt: null,
          cancelAtPeriodEnd: false,
          currentPeriodEnd: nextPeriodEnd,
          providerSubscriptionId: providerSubId,
        },
      });

      if (pendingPayment && pendingPayment.status !== "SUCCESS") {
        await tx.payment.update({
          where: { id: pendingPayment.id },
          data: { status: "SUCCESS", phonepeTransactionId: paymentEntityId ?? null },
        });
      }

      if (meta.couponCode) {
        await tx.planCoupon.updateMany({
          where: { code: meta.couponCode },
          data: { redeemedCount: { increment: 1 } },
        });
      }

      const gst = computeSaasGstBreakdown(subtotalInPaise, subscription.store.profile?.stateCode);
      const invoiceNumber = `SHP-${now.getUTCFullYear()}-${String(now.getTime()).slice(-6)}`;

      await tx.billingInvoice.create({
        data: {
          invoiceNumber,
          subscriptionId: subscription.id,
          storeId: subscription.storeId,
          planKey: targetPlan?.key ?? subscription.plan.key,
          billingCycle,
          subtotalInPaise: gst.subtotalInPaise,
          discountInPaise,
          gstInPaise: gst.gstInPaise,
          cgstInPaise: gst.cgstInPaise,
          sgstInPaise: gst.sgstInPaise,
          igstInPaise: gst.igstInPaise,
          totalInPaise: gst.totalInPaise,
          couponCode: meta.couponCode ?? null,
          status: "PAID",
          providerPaymentId: paymentEntityId ?? eventId,
          periodStart: now,
          periodEnd: nextPeriodEnd,
        },
      });
    } else if (event === "subscription.pending" || event === "invoice.payment_failed") {
      await tx.subscription.update({
        where: { id: subscription.id },
        data: {
          status: "PAST_DUE",
          graceEndsAt: subscription.graceEndsAt ?? new Date(now.getTime() + GRACE_DAYS_MS),
        },
      });
    } else if (event === "subscription.halted") {
      await tx.subscription.update({
        where: { id: subscription.id },
        data: { status: "EXPIRED" },
      });
    } else if (event === "subscription.cancelled") {
      await tx.subscription.update({
        where: { id: subscription.id },
        data: { status: "CANCELLED" },
      });
    }

    await tx.webhookEventLog.update({
      where: {
        provider_storeId_eventId: {
          provider: "razorpay",
          storeId: subscription.storeId,
          eventId,
        },
      },
      data: { status: "PROCESSED", processedAt: new Date() },
    });

    return { deduplicated: false as const };
  });

  if ("error" in outcome && outcome.error) {
    return NextResponse.json({ error: outcome.error }, { status: 400 });
  }

  if (!outcome.deduplicated) {
    await logActivity({
      storeId: subscription.storeId,
      action: `BILLING_WEBHOOK_${event.toUpperCase().replace(".", "_")}`,
      entityType: "Subscription",
      entityId: subscription.id,
      metadata: { eventId, providerSubId },
    });
  }

  return NextResponse.json({ received: true, deduplicated: outcome.deduplicated });
}
