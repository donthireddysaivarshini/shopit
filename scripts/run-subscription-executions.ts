/**
 * Finds ACTIVE subscriptions whose currentPeriodEnd has passed and charges
 * the next cycle via PhonePe's recurring execution API. In production this
 * would run on a schedule (Vercel Cron / node-cron); for this local MVP it's
 * invoked manually with `npm run subscriptions:execute`.
 */
import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { executeSubscriptionTransaction } from "../src/lib/phonepe/client";

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter });
const PERIOD_LENGTH_MS = 30 * 24 * 60 * 60 * 1000;

async function main() {
  const dueSubscriptions = await prisma.subscription.findMany({
    where: { status: "ACTIVE", currentPeriodEnd: { lte: new Date() } },
    include: { plan: true },
  });

  if (dueSubscriptions.length === 0) {
    console.log("No subscriptions due for renewal.");
    return;
  }

  for (const subscription of dueSubscriptions) {
    const merchantTransactionId = `sub_${subscription.id}_exec_${Date.now()}`;
    console.log(`Charging subscription ${subscription.id} (${subscription.plan.name})...`);

    const result = await executeSubscriptionTransaction({
      merchantSubscriptionId: `sub_${subscription.id}`,
      merchantTransactionId,
      amountInPaise: subscription.plan.priceInPaise,
    });

    // In mock mode this succeeds immediately with no webhook round trip, so
    // we record the outcome directly here (a real PhonePe webhook call would
    // do this same update via /api/webhooks/phonepe/subscription instead).
    await prisma.payment.create({
      data: {
        purpose: "SUBSCRIPTION_EXECUTION",
        status: result.success ? "SUCCESS" : "FAILED",
        amountInPaise: subscription.plan.priceInPaise,
        merchantTransactionId,
        subscriptionId: subscription.id,
        rawResponse: result.raw as object,
      },
    });

    await prisma.subscription.update({
      where: { id: subscription.id },
      data: {
        status: result.success ? "ACTIVE" : "PAST_DUE",
        currentPeriodEnd: result.success ? new Date(Date.now() + PERIOD_LENGTH_MS) : subscription.currentPeriodEnd,
      },
    });

    console.log(`  -> ${result.success ? "success" : "failed"}`);
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
