import { randomBytes } from "node:crypto";
import type { Payment, Plan, Prisma, Subscription } from "@/generated/prisma/client";
import { addCycle, couponProblem, GRACE_DAYS, planAmounts, splitGst, type Amounts, type BillingCycle } from "@/lib/billing/pricing";
import { billingProviderNamed, getBillingProvider, type ProviderCharge } from "@/lib/billing/provider";
import { prisma } from "@/lib/db";
import type { PlatformEmail } from "@/lib/email/templates";
import { checkPlanDowngradeCompatibility } from "@/lib/entitlements";
import { getIndianFinancialYear } from "@/lib/gst/calculator";
import { formatPaise } from "@/lib/money";
import { queueEmail } from "@/lib/notifications/outbox";
import { GatewayRejectedError } from "@/lib/payments/http";
import { getAppOrigin } from "@/lib/storefront-url";

/**
 * The only code that changes a Subscription (ADR-029).
 *
 * Every checkout is an "attempt": a Payment row with purpose SUBSCRIPTION_MANDATE that keeps the plan and
 * the exact amounts. INITIATED: a link was made. PENDING: the merchant gave permission, the first payment
 * comes later. SUCCESS: it pays the plan. A plan changes only when a payment of its attempt is verified;
 * then the attempts before it are closed and cancelled at the provider, so a store never pays twice.
 */
type Tx = Prisma.TransactionClient;
type Terms = Amounts & {
  planId: string; planName: string; cycle: BillingCycle; couponCode: string | null; startsAt: string | null;
  /** Another attempt took its place, or the merchant cancelled. */
  closed?: true;
  /** What the provider still has to be told. Kept until it has agreed. */
  cancel?: "NOW" | "CYCLE_END";
  /** The provider has agreed to stop it at the end of the paid time. */
  stopsAtEnd?: true;
};
const DAY = 86_400_000;
const HOUR = 3_600_000;
/** Razorpay takes a due payment within some hours; only then is it late. */
const LATE_AFTER = DAY;
const PURPOSE = "SUBSCRIPTION_MANDATE" as const;

export class BillingError extends Error {}

const termsOf = (attempt: Pick<Payment, "rawResponse">) => attempt.rawResponse as unknown as Terms;
const isLive = (attempt: Payment) => (attempt.status === "PENDING" || attempt.status === "SUCCESS") && !termsOf(attempt).closed;
const patchTerms = (tx: Tx, attempt: Payment, change: Partial<Terms>, status?: Payment["status"]) =>
  tx.payment.update({ where: { id: attempt.id }, data: { rawResponse: { ...termsOf(attempt), ...change } as unknown as Prisma.InputJsonValue, ...(status ? { status } : {}) } });

/** Everything about the plan of one store happens one after the other. */
const lockBilling = (tx: Tx, storeId: string) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`billing:${storeId}`}, 0))`;
const attemptsOf = (tx: Tx, subscriptionId: string) => tx.payment.findMany({ where: { subscriptionId, purpose: PURPOSE }, orderBy: { createdAt: "asc" } });

async function tellOwner(tx: Tx, storeId: string, key: string, type: Extract<PlatformEmail["type"], `PLAN_${string}`>, more: { date?: Date | null; amount?: number; planName?: string } = {}) {
  const store = await tx.store.findUniqueOrThrow({ where: { id: storeId }, select: { name: true, owner: { select: { email: true } } } });
  const date = more.date ? more.date.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" }) : "";
  const vars = { storeName: store.name, url: `${getAppOrigin()}/dashboard/stores/${storeId}/billing`, date, amount: more.amount === undefined ? "" : formatPaise(more.amount), planName: more.planName ?? "" };
  await queueEmail(tx, { type, vars, to: store.owner.email, storeId, dedupeKey: `${type}:${key}` });
}

// ---------- Choosing a plan ----------

/** The day until which the merchant has paid or is on trial; a new plan starts then, so no day is paid twice. */
export function startOfNewPlan(sub: Pick<Subscription, "status" | "trialEndsAt" | "currentPeriodEnd">, now = new Date()): Date | null {
  const until = sub.status === "TRIALING" ? sub.trialEndsAt : sub.status === "ACTIVE" || sub.status === "CANCELLED" ? sub.currentPeriodEnd : null;
  return until && until.getTime() > now.getTime() + HOUR ? until : null;
}

/** Makes the payment page. Nothing about the current plan changes here. */
export async function startCheckout(input: { storeId: string; planId: string; cycle: BillingCycle; couponCode: string }): Promise<{ url: string }> {
  const { storeId, planId, cycle, couponCode } = input;
  const plan = await prisma.plan.findUnique({ where: { id: planId } });
  if (!plan) throw new BillingError("Choose one of the plans.");
  const fits = await checkPlanDowngradeCompatibility(storeId, planId);
  if (!fits.allowed) throw new BillingError(fits.reasons.join(" "));
  const coupon = couponCode ? await prisma.planCoupon.findUnique({ where: { code: couponCode } }) : null;
  const refused = couponCode && couponProblem(coupon, couponCode);
  if (refused) throw new BillingError(refused);
  let provider;
  try {
    provider = getBillingProvider();
  } catch {
    throw new BillingError("Plans cannot be paid online right now. Please write to us.");
  }

  const { attempt, terms } = await prisma.$transaction(async (tx) => {
    await lockBilling(tx, storeId);
    const sub = (await tx.subscription.findUnique({ where: { storeId } })) ?? (await tx.subscription.create({ data: { storeId, planId, status: "PENDING", provider: provider.name, billingCycle: cycle } }));
    if (sub.status === "ACTIVE" && sub.planId === planId && sub.billingCycle === cycle && !sub.cancelAtPeriodEnd) throw new BillingError("You have this plan already.");
    const attempts = await attemptsOf(tx, sub.id);
    if (attempts.some((a) => a.status === "PENDING" && isLive(a) && termsOf(a).planId === planId && termsOf(a).cycle === cycle)) throw new BillingError("You have chosen this plan already. It starts by itself.");
    // Links that were never used: two of them could otherwise both be paid.
    for (const open of attempts.filter((a) => a.status === "INITIATED")) await patchTerms(tx, open, { closed: true, ...(open.providerOrderId ? { cancel: "NOW" } : {}) }, "FAILED");
    if (cycle === "YEARLY" && plan.yearlyPriceInPaise <= 0) throw new BillingError("This plan is only offered by the month.");
    const terms: Terms = { ...planAmounts(plan, cycle, coupon ? Math.min(90, Math.max(1, coupon.discountPercent)) : 0), planId, planName: plan.name, cycle, couponCode: coupon?.code ?? null, startsAt: startOfNewPlan(sub)?.toISOString() ?? null };
    const attempt = await tx.payment.create({
      data: { purpose: PURPOSE, status: "INITIATED", provider: provider.name, amountInPaise: terms.totalInPaise, merchantTransactionId: `sub_${sub.id}_${randomBytes(5).toString("hex")}`, subscriptionId: sub.id, rawResponse: terms as unknown as Prisma.InputJsonValue },
    });
    return { attempt, terms };
  });

  try {
    const { id, url } = await provider.createSubscription({ attemptId: attempt.id, planName: plan.name, cycle, amountInPaise: terms.totalInPaise, startsAt: terms.startsAt ? new Date(terms.startsAt) : null });
    await prisma.payment.update({ where: { id: attempt.id }, data: { providerOrderId: id } });
    void tellProvider(attempt.subscriptionId!).catch(() => undefined);
    return { url };
  } catch (err) {
    console.error("[billing] checkout:", err instanceof Error ? err.message : "unknown error");
    await prisma.payment.update({ where: { id: attempt.id }, data: { status: "FAILED", failureMessage: err instanceof Error ? err.message.slice(0, 300) : null } });
    throw new BillingError("The payment page could not be opened. Nothing was charged. Please try again in a few minutes.");
  }
}

/** Runs to the end of the paid time; a plan that was chosen for later never starts. */
export async function cancelPlan(storeId: string): Promise<{ endsAt: Date | null }> {
  const { id, endsAt } = await prisma.$transaction(async (tx) => {
    await lockBilling(tx, storeId);
    const sub = await tx.subscription.findUnique({ where: { storeId } });
    const attempts = sub ? (await attemptsOf(tx, sub.id)).filter(isLive) : [];
    if (!sub || (attempts.length === 0 && sub.status !== "ACTIVE") || sub.cancelAtPeriodEnd) throw new BillingError("There is nothing to cancel.");
    for (const a of attempts) {
      const later = a.status === "PENDING";
      await patchTerms(tx, a, { closed: true, cancel: later || sub.status !== "ACTIVE" ? "NOW" : "CYCLE_END" });
    }
    // On trial, or already unpaid: only the payments stop, the dates stay.
    if (sub.status === "ACTIVE") await tx.subscription.update({ where: { id: sub.id }, data: { cancelAtPeriodEnd: true } });
    const end = sub.status === "TRIALING" ? sub.trialEndsAt : sub.status === "PAST_DUE" ? sub.graceEndsAt : sub.currentPeriodEnd;
    await tellOwner(tx, storeId, `${sub.id}:${attempts.at(-1)?.id ?? sub.updatedAt.getTime()}`, "PLAN_CANCELLED", { date: end });
    return { id: sub.id, endsAt: end };
  });
  await tellProvider(id);
  return { endsAt };
}

/** Cancels at the provider what was closed here. What does not work now is tried again every hour. */
export async function tellProvider(subscriptionId: string): Promise<void> {
  const attempts = await prisma.payment.findMany({ where: { subscriptionId, purpose: PURPOSE, providerOrderId: { not: null } } });
  for (const attempt of attempts) {
    const { cancel } = termsOf(attempt);
    const provider = cancel && billingProviderNamed(attempt.provider);
    if (!provider) continue;
    try {
      if (cancel === "NOW" || !termsOf(attempt).stopsAtEnd) await provider.cancelSubscription(attempt.providerOrderId!, cancel === "CYCLE_END");
    } catch (err) {
      console.error(`[billing] cancel ${attempt.id}:`, err instanceof Error ? err.message : "unknown error");
      if (!(err instanceof GatewayRejectedError)) continue;
      // Refused can mean "it has ended already". Only the provider's own answer settles it.
      const state = await provider.fetchSubscription(attempt.providerOrderId!).catch(() => null);
      if (!state || !["cancelled", "completed", "expired"].includes(state.status)) continue;
    }
    await prisma.$executeRaw`UPDATE "Payment" SET "rawResponse" = ("rawResponse"::jsonb - 'cancel') || ${JSON.stringify(cancel === "CYCLE_END" ? { stopsAtEnd: true } : {})}::jsonb WHERE id = ${attempt.id}`;
  }
}

// ---------- What the provider reports ----------

export type BillingEvent = { type: string; providerSubscriptionId: string; at: Date; charge: ProviderCharge | null };
type Outcome = { status: "PROCESSED" | "IGNORED" | "FAILED"; note?: string };

/** Repeated, late and mixed-up messages are normal; each is safe. */
export async function applyBillingEvent(event: BillingEvent): Promise<Outcome> {
  const found = await prisma.payment.findFirst({ where: { purpose: PURPOSE, providerOrderId: event.providerSubscriptionId }, include: { subscription: { select: { id: true, storeId: true } } } });
  if (!found?.subscription) return { status: "IGNORED", note: "No plan of a store on Shopit." };
  const { id: subscriptionId, storeId } = found.subscription;
  const outcome = await prisma.$transaction(async (tx): Promise<Outcome> => {
    await lockBilling(tx, storeId);
    const attempt = await tx.payment.findUniqueOrThrow({ where: { id: found.id } });
    const sub = await tx.subscription.findUniqueOrThrow({ where: { id: subscriptionId }, include: { plan: true } });
    switch (event.type) {
      case "subscription.authenticated":
        return allowedTx(tx, sub, attempt);
      case "subscription.charged":
        return event.charge ? chargedTx(tx, sub, attempt, event.charge) : { status: "FAILED", note: "The message has no payment." };
      case "subscription.pending":
      case "subscription.halted":
        return failedTx(tx, sub, attempt, event.at);
      case "subscription.cancelled":
      case "subscription.completed":
      case "subscription.expired":
        return endedTx(tx, sub, attempt);
      default:
        // "activated" comes without a payment that can be checked; "charged" follows it.
        return { status: "IGNORED" };
    }
  }, { timeout: 20_000 });
  void tellProvider(subscriptionId).catch(() => undefined);
  return outcome;
}

type Sub = Subscription & { plan: Plan };

/** Permission given, first payment later: the plan before it runs to its end. */
async function allowedTx(tx: Tx, sub: Sub, attempt: Payment): Promise<Outcome> {
  if (attempt.status !== "INITIATED" && !termsOf(attempt).closed) return { status: "PROCESSED" };
  if (termsOf(attempt).closed) {
    // An old link was used after another one was made.
    await patchTerms(tx, attempt, { cancel: "NOW" });
    return { status: "PROCESSED", note: "This link had been replaced; it is cancelled." };
  }
  await patchTerms(tx, attempt, {}, "PENDING");
  for (const other of (await attemptsOf(tx, sub.id)).filter((a) => a.id !== attempt.id && isLive(a))) {
    const running = other.status === "SUCCESS";
    // The running one still pays for its own time, and stops at its end.
    await patchTerms(tx, other, running ? { cancel: "CYCLE_END" } : { closed: true, cancel: "NOW" });
  }
  return { status: "PROCESSED" };
}

async function chargedTx(tx: Tx, sub: Sub, attempt: Payment, charge: ProviderCharge): Promise<Outcome> {
  const terms = termsOf(attempt);
  // Paid for something that had been replaced: the money is booked and somebody has to send it back. Said again each time it is asked.
  const wrong = terms.closed && (attempt.status !== "SUCCESS" || sub.providerSubscriptionId !== attempt.providerOrderId) ? ({ status: "FAILED", note: "Paid for a plan or a link that had been replaced. Send this payment back in Razorpay." } as const) : null;
  if (await tx.billingInvoice.count({ where: { providerPaymentId: charge.paymentId } })) return wrong ?? { status: "PROCESSED", note: "This payment was booked before." };
  if (charge.amountInPaise !== terms.totalInPaise || charge.currency !== "INR") return { status: "FAILED", note: `Paid ${charge.amountInPaise} ${charge.currency}, expected ${terms.totalInPaise} INR. The plan did not change.` };

  const now = new Date();
  const start = charge.periodStart ?? (sub.status === "ACTIVE" && attempt.status === "SUCCESS" && sub.currentPeriodEnd ? sub.currentPeriodEnd : now);
  const end = charge.periodEnd && charge.periodEnd > start ? charge.periodEnd : addCycle(start, terms.cycle);
  const plan = await tx.plan.findUniqueOrThrow({ where: { id: terms.planId } });
  await invoiceTx(tx, sub, plan, terms, charge.paymentId, start, end);
  if (wrong) {
    await patchTerms(tx, attempt, { cancel: "NOW" });
    return wrong;
  }

  const first = attempt.status !== "SUCCESS";
  if (first) {
    await tx.payment.update({ where: { id: attempt.id }, data: { status: "SUCCESS", providerPaymentId: charge.paymentId, verifiedAt: now, capturedAt: now } });
    if (terms.couponCode) await tx.planCoupon.updateMany({ where: { code: terms.couponCode }, data: { redeemedCount: { increment: 1 } } });
    for (const other of (await attemptsOf(tx, sub.id)).filter((a) => a.id !== attempt.id && isLive(a))) await patchTerms(tx, other, { closed: true, cancel: "NOW" });
  }
  await tx.subscription.update({
    where: { id: sub.id },
    data: {
      planId: plan.id, billingCycle: terms.cycle, status: "ACTIVE", provider: attempt.provider!, providerSubscriptionId: attempt.providerOrderId, graceEndsAt: null,
      currentPeriodEnd: end, ...(first ? { cancelAtPeriodEnd: false } : {}),
    },
  });
  await tellOwner(tx, sub.storeId, charge.paymentId, "PLAN_PAID", { date: end, amount: charge.amountInPaise, planName: plan.name });
  return { status: "PROCESSED" };
}

async function invoiceTx(tx: Tx, sub: Sub, plan: Plan, terms: Terms, paymentId: string, periodStart: Date, periodEnd: Date) {
  const profile = await tx.storeProfile.findUnique({ where: { storeId: sub.storeId }, select: { stateCode: true, gstin: true } });
  // One series for all merchants, without gaps: the lock is held until the end of the transaction.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('billing-invoice-number', 0))`;
  const series = `SHP/${getIndianFinancialYear().replace(/^20(\d\d)-(?:20)?(\d\d)$/, "$1$2")}/`;
  const last = await tx.billingInvoice.findFirst({ where: { invoiceNumber: { startsWith: series } }, orderBy: { invoiceNumber: "desc" }, select: { invoiceNumber: true } });
  const number = Number(last?.invoiceNumber.slice(series.length) ?? 0) + 1;
  await tx.billingInvoice.create({
    data: {
      invoiceNumber: `${series}${String(number).padStart(6, "0")}`, subscriptionId: sub.id, storeId: sub.storeId, planKey: plan.key, billingCycle: terms.cycle,
      subtotalInPaise: terms.subtotalInPaise, discountInPaise: terms.discountInPaise, gstInPaise: terms.gstInPaise, ...splitGst(terms.gstInPaise, profile?.gstin?.slice(0, 2) ?? profile?.stateCode),
      totalInPaise: terms.totalInPaise, couponCode: terms.couponCode, providerPaymentId: paymentId, periodStart, periodEnd,
    },
  });
}

/** A payment did not work. Razorpay tries again for some days; the shop stays open for seven. */
async function failedTx(tx: Tx, sub: Sub, attempt: Payment, at: Date): Promise<Outcome> {
  if (termsOf(attempt).closed || !["SUCCESS", "PENDING"].includes(attempt.status)) return { status: "IGNORED", note: "Not the plan in use." };
  if (attempt.status === "SUCCESS" && sub.providerSubscriptionId !== attempt.providerOrderId) return { status: "IGNORED", note: "Not the plan in use." };
  const lastPaid = await tx.billingInvoice.findFirst({ where: { subscriptionId: sub.id }, orderBy: { issuedAt: "desc" }, select: { issuedAt: true } });
  if (lastPaid && lastPaid.issuedAt >= at) return { status: "IGNORED", note: "Older than the last payment." };
  if (sub.status === "PAST_DUE" && sub.graceEndsAt) await failedMailTx(tx, sub, sub.graceEndsAt);
  if (!["ACTIVE", "TRIALING"].includes(sub.status)) return { status: "PROCESSED" };
  await graceTx(tx, sub, new Date(Math.max(at.getTime(), Date.now() - GRACE_DAYS * DAY)));
  return { status: "PROCESSED" };
}

async function graceTx(tx: Tx, sub: Sub, from: Date) {
  const graceEndsAt = new Date(from.getTime() + GRACE_DAYS * DAY);
  await tx.subscription.update({ where: { id: sub.id }, data: { status: "PAST_DUE", graceEndsAt } });
  await failedMailTx(tx, sub, graceEndsAt);
}
/** Once for each period of grace, however often the provider tries. */
const failedMailTx = (tx: Tx, sub: Sub, graceEndsAt: Date) => tellOwner(tx, sub.storeId, `${sub.id}:${graceEndsAt.toISOString().slice(0, 10)}`, "PLAN_PAYMENT_FAILED", { date: graceEndsAt });

async function endedTx(tx: Tx, sub: Sub, attempt: Payment): Promise<Outcome> {
  const wasLive = isLive(attempt);
  const terms = { ...termsOf(attempt), closed: true as const };
  delete terms.cancel;
  await tx.payment.update({ where: { id: attempt.id }, data: { rawResponse: terms as unknown as Prisma.InputJsonValue, ...(attempt.status === "INITIATED" ? { status: "FAILED" } : {}) } });
  if (sub.providerSubscriptionId !== attempt.providerOrderId) return { status: "PROCESSED" };
  // Ended at Razorpay, for example by the merchant's bank: the paid time still counts.
  const next = (await attemptsOf(tx, sub.id)).some((a) => a.id !== attempt.id && isLive(a));
  if (sub.status === "ACTIVE" && !next && !sub.cancelAtPeriodEnd && wasLive) {
    await tx.subscription.update({ where: { id: sub.id }, data: { cancelAtPeriodEnd: true } });
    await tellOwner(tx, sub.storeId, `${sub.id}:${attempt.id}`, "PLAN_CANCELLED", { date: sub.currentPeriodEnd });
  }
  return { status: "PROCESSED" };
}

// ---------- By the clock ----------

/** Asks the provider about one attempt and books what no message told us. */
async function askProvider(attempt: Payment): Promise<void> {
  const provider = billingProviderNamed(attempt.provider);
  const state = attempt.providerOrderId && provider ? await provider.fetchSubscription(attempt.providerOrderId).catch(() => null) : null;
  if (!state) return;
  const tell = (type: string, charge: ProviderCharge | null = null) => applyBillingEvent({ type, providerSubscriptionId: attempt.providerOrderId!, at: new Date(), charge });
  if (attempt.status === "INITIATED" && ["authenticated", "active", "pending"].includes(state.status)) await tell("subscription.authenticated");
  for (const charge of state.charges) await tell("subscription.charged", charge);
  if (["pending", "halted", "cancelled", "completed", "expired"].includes(state.status)) await tell(`subscription.${state.status}`);
}

/**
 * Every hour (BIL-11): reminders, the end of trials and of the seven days, payments no message told us
 * about, and cancellations the provider has not confirmed. Opening a page never changes a plan.
 */
export async function sweepSubscriptions(now = new Date(), /** Only these stores, for tests with a moved clock. */ only?: string[]): Promise<{ reminded: number; late: number; paused: number }> {
  const count = { reminded: 0, late: 0, paused: 0 };
  const waiting = await prisma.payment.findMany({
    where: {
      purpose: PURPOSE, provider: "RAZORPAY", providerOrderId: { not: null }, ...(only ? { AND: { subscription: { storeId: { in: only } } } } : {}),
      OR: [{ status: "INITIATED", createdAt: { gte: new Date(now.getTime() - 3 * DAY) } }, { status: { in: ["PENDING", "SUCCESS"] }, subscription: { OR: [{ status: "PAST_DUE" }, { currentPeriodEnd: { lte: now } }, { trialEndsAt: { lte: now }, status: "TRIALING" }] } }],
    },
    take: 500,
  });
  for (const attempt of waiting) if (!termsOf(attempt).closed) await askProvider(attempt).catch((err) => console.error(`[billing] ask ${attempt.id}:`, err instanceof Error ? err.message : "unknown error"));
  const open = await prisma.$queryRaw<{ subscriptionId: string }[]>`SELECT DISTINCT "subscriptionId" FROM "Payment" WHERE purpose = 'SUBSCRIPTION_MANDATE' AND "rawResponse"::jsonb ? 'cancel' AND "subscriptionId" IS NOT NULL`;
  for (const { subscriptionId } of open) await tellProvider(subscriptionId);

  const due = await prisma.subscription.findMany({
    where: {
      ...(only ? { storeId: { in: only } } : {}),
      OR: [
        { status: "TRIALING", trialEndsAt: { lte: new Date(now.getTime() + 3 * DAY) } },
        { status: { in: ["ACTIVE", "CANCELLED"] }, currentPeriodEnd: { lte: now } },
        { status: "PAST_DUE", graceEndsAt: { lte: now } },
      ],
    },
    select: { id: true, storeId: true },
  });
  for (const { id, storeId } of due) {
    const what = await prisma.$transaction(async (tx) => {
      await lockBilling(tx, storeId);
      const sub = await tx.subscription.findUniqueOrThrow({ where: { id }, include: { plan: true } });
      const attempts = (await attemptsOf(tx, id)).filter(isLive);
      const pause = async (type: "PLAN_TRIAL_ENDED" | "PLAN_STORE_PAUSED") => {
        await tx.subscription.update({ where: { id }, data: { status: "EXPIRED" } });
        await tellOwner(tx, storeId, `${id}:${now.toISOString().slice(0, 10)}`, type);
        return "paused" as const;
      };
      if (sub.status === "TRIALING" && sub.trialEndsAt) {
        const left = sub.trialEndsAt.getTime() - now.getTime();
        const chosen = attempts.some((a) => a.status === "PENDING");
        if (left <= 0) {
          if (!chosen) return pause("PLAN_TRIAL_ENDED");
          // The first payment is on its way: the shop stays open meanwhile.
          await tx.subscription.update({ where: { id }, data: { status: "PAST_DUE", graceEndsAt: new Date(sub.trialEndsAt.getTime() + GRACE_DAYS * DAY) } });
          return null;
        }
        if (chosen) return null;
        await tellOwner(tx, storeId, `${id}:${left <= DAY ? 1 : 3}:${sub.trialEndsAt.toISOString().slice(0, 10)}`, "PLAN_TRIAL_ENDING", { date: sub.trialEndsAt });
        return "reminded" as const;
      }
      if (sub.status === "PAST_DUE") return sub.graceEndsAt && sub.graceEndsAt <= now ? pause("PLAN_STORE_PAUSED") : null;
      if (!sub.currentPeriodEnd || sub.currentPeriodEnd > now) return null;
      if (sub.status === "CANCELLED" || (sub.status === "ACTIVE" && sub.cancelAtPeriodEnd && !attempts.some((a) => a.status === "PENDING"))) return pause("PLAN_STORE_PAUSED");
      if (sub.status === "ACTIVE" && sub.currentPeriodEnd.getTime() + LATE_AFTER <= now.getTime()) {
        await graceTx(tx, sub, sub.currentPeriodEnd);
        return "late" as const;
      }
      return null;
    });
    if (what) count[what]++;
  }
  return count;
}

/** For the billing page and the admin: what happens next. */
export async function loadPlanState(storeId: string, now = new Date()) {
  const sub = await prisma.subscription.findUnique({ where: { storeId }, include: { plan: true } });
  if (!sub) return null;
  const attempts = await prisma.payment.findMany({ where: { subscriptionId: sub.id, purpose: PURPOSE }, orderBy: { createdAt: "asc" } });
  const next = attempts.findLast((a) => a.status === "PENDING" && isLive(a));
  const running = attempts.findLast((a) => a.status === "SUCCESS" && a.providerOrderId === sub.providerSubscriptionId);
  const opened = attempts.findLast((a) => a.status === "INITIATED");
  const describe = (a: Payment) => ({ planName: termsOf(a).planName, cycle: termsOf(a).cycle, totalInPaise: termsOf(a).totalInPaise, startsAt: termsOf(a).startsAt });
  return {
    sub,
    next: next ? describe(next) : null,
    /** The next payment of the plan in use. Null: none will be taken. */
    renewalInPaise: running && sub.status === "ACTIVE" && !sub.cancelAtPeriodEnd && !next ? termsOf(running).totalInPaise : null,
    /** The merchant may be coming back from the payment page right now. */
    waiting: Boolean(opened?.providerOrderId && now.getTime() - opened.createdAt.getTime() < 15 * 60_000),
  };
}

// ---------- By the Shopit team ----------

async function byHand(storeId: string, work: (tx: Tx, sub: Subscription, attempts: Payment[]) => Promise<Date>): Promise<Date> {
  return prisma.$transaction(async (tx) => {
    await lockBilling(tx, storeId);
    const sub = await tx.subscription.findUnique({ where: { storeId } });
    if (!sub) throw new BillingError("This store has no plan yet.");
    const attempts = (await attemptsOf(tx, sub.id)).filter(isLive);
    return work(tx, sub, attempts);
  });
}

/** Only while on trial, or after a trial that ended without a payment. A paying store never becomes a trial. */
export const extendTrial = (storeId: string, days: number, now = new Date()): Promise<Date> =>
  byHand(storeId, async (tx, sub, attempts) => {
    const paid = attempts.length > 0 || (await tx.billingInvoice.count({ where: { subscriptionId: sub.id } })) > 0;
    if (paid || (sub.status !== "TRIALING" && !(sub.status === "EXPIRED" && sub.trialEndsAt))) throw new BillingError("Only a trial can be made longer. This store has a plan.");
    const trialEndsAt = new Date(Math.max(now.getTime(), sub.trialEndsAt?.getTime() ?? 0) + days * DAY);
    await tx.subscription.update({ where: { id: sub.id }, data: { status: "TRIALING", trialEndsAt, currentPeriodEnd: trialEndsAt } });
    return trialEndsAt;
  });

/** A plan without payment, for a number of months. Refused while the merchant pays, so nobody pays for a gift. */
export const givePlan = (storeId: string, planId: string, months: number, now = new Date()): Promise<Date> =>
  byHand(storeId, async (tx, sub, attempts) => {
    if (attempts.length > 0) throw new BillingError("This merchant pays by themselves. They have to cancel first.");
    const plan = await tx.plan.findUnique({ where: { id: planId } });
    if (!plan) throw new BillingError("Choose one of the plans.");
    let end = now;
    for (let i = 0; i < months; i++) end = addCycle(end, "MONTHLY");
    await tx.subscription.update({ where: { id: sub.id }, data: { planId, status: "ACTIVE", provider: "MANUAL", providerSubscriptionId: null, billingCycle: "MONTHLY", trialEndsAt: null, graceEndsAt: null, cancelAtPeriodEnd: false, currentPeriodEnd: end } });
    return end;
  });

/** What comes in each month from paying stores, without GST. Yearly plans count with a twelfth. */
export async function monthlyRevenue(): Promise<{ inPaise: number; paying: number }> {
  const running = await prisma.payment.findMany({ where: { purpose: PURPOSE, status: "SUCCESS", provider: { not: "MOCK" }, subscription: { status: { in: ["ACTIVE", "PAST_DUE"] } } }, include: { subscription: { select: { providerSubscriptionId: true } } } });
  const current = running.filter((a) => a.providerOrderId === a.subscription!.providerSubscriptionId);
  return { paying: current.length, inPaise: current.reduce((sum, a) => sum + Math.round(termsOf(a).subtotalInPaise / (termsOf(a).cycle === "YEARLY" ? 12 : 1)), 0) };
}
