import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { verifyWebhookSignature, decodeWebhookPayload } from "@/lib/phonepe/client";

const subscriptionWebhookSchema = z.object({
  data: z.object({
    merchantSubscriptionId: z.string().min(1),
    merchantTransactionId: z.string().min(1).optional(),
    transactionId: z.string().optional(),
    amount: z.number().int().nonnegative(),
    state: z.enum(["COMPLETED", "FAILED", "PENDING"]),
  }),
});

const SUBSCRIPTION_PREFIX = "sub_";
const PERIOD_LENGTH_MS = 30 * 24 * 60 * 60 * 1000;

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

  const parsed = subscriptionWebhookSchema.safeParse(decodedRaw);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid webhook data shape" }, { status: 400 });
  }

  const { merchantSubscriptionId, merchantTransactionId, transactionId, amount, state } = parsed.data.data;

  if (!merchantSubscriptionId.startsWith(SUBSCRIPTION_PREFIX)) {
    return NextResponse.json({ error: "Unrecognized subscription id" }, { status: 400 });
  }
  const subscriptionId = merchantSubscriptionId.slice(SUBSCRIPTION_PREFIX.length);

  const subscription = await prisma.subscription.findUnique({
    where: { id: subscriptionId },
    include: { plan: true },
  });
  if (!subscription) {
    return NextResponse.json({ error: "Unknown subscription" }, { status: 404 });
  }

  const txnId = merchantTransactionId ?? `${merchantSubscriptionId}_${transactionId ?? state}`;
  const nextStatus = state === "COMPLETED" ? "SUCCESS" : state === "FAILED" ? "FAILED" : "PENDING";

  const result = await prisma.$transaction(async (tx) => {
    const existingPayment = await tx.payment.findUnique({ where: { merchantTransactionId: txnId } });
    if (existingPayment && (existingPayment.status === "SUCCESS" || existingPayment.status === "FAILED")) {
      return { deduplicated: true as const, error: null };
    }

    const rawObj = existingPayment?.rawResponse as { targetPlanId?: string } | null | undefined;
    const targetPlanId = rawObj?.targetPlanId ?? subscription.planId;
    const targetPlan =
      targetPlanId === subscription.planId
        ? subscription.plan
        : await tx.plan.findUnique({ where: { id: targetPlanId } });

    if (!targetPlan) {
      return { deduplicated: false as const, error: "Target plan not found" };
    }

    if (state === "COMPLETED" && amount !== targetPlan.priceInPaise) {
      return { deduplicated: false as const, error: "Subscription amount mismatch" };
    }

    const isFirstActivation = subscription.status === "PENDING";

    if (existingPayment) {
      const claimed = await tx.payment.updateMany({
        where: { id: existingPayment.id, status: { in: ["INITIATED", "PENDING"] } },
        data: {
          status: nextStatus,
          phonepeTransactionId: transactionId,
          rawResponse: decodedRaw as object,
        },
      });
      if (claimed.count === 0) {
        return { deduplicated: true as const, error: null };
      }
    } else {
      await tx.payment.create({
        data: {
          purpose: isFirstActivation ? "SUBSCRIPTION_MANDATE" : "SUBSCRIPTION_EXECUTION",
          status: nextStatus,
          amountInPaise: amount,
          merchantTransactionId: txnId,
          phonepeTransactionId: transactionId,
          subscriptionId: subscription.id,
          rawResponse: decodedRaw as object,
        },
      });
    }

    if (state === "COMPLETED") {
      await tx.subscription.update({
        where: { id: subscription.id },
        data: {
          planId: targetPlan.id,
          status: "ACTIVE",
          phonepeMandateId: subscription.phonepeMandateId ?? merchantSubscriptionId,
          currentPeriodEnd: new Date(Date.now() + PERIOD_LENGTH_MS),
        },
      });

      // A payment never lifts a suspension.
      await tx.store.updateMany({
        where: { id: subscription.storeId, status: { not: "SUSPENDED" } },
        data: { status: "ACTIVE" },
      });
    } else if (state === "FAILED") {
      await tx.subscription.update({
        where: { id: subscription.id },
        data: { status: isFirstActivation ? "CANCELLED" : "PAST_DUE" },
      });
    }

    return { deduplicated: false as const, error: null };
  });

  if (result.error) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }

  return NextResponse.json({ received: true, deduplicated: result.deduplicated });
}
