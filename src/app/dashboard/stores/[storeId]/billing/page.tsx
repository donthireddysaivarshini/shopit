import { AccessDenied } from "@/components/dashboard/access-denied";
import { BillingConsole } from "@/components/dashboard/billing-console";
import { planAmounts, taxNote } from "@/lib/billing/pricing";
import { loadPlanState } from "@/lib/billing/subscriptions";
import { checkPagePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { isSubscriptionEntitledNow, parseEntitlements } from "@/lib/entitlements";

const day = (d: Date | string | null | undefined) => (d ? new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" }) : null);

export default async function BillingPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const ctx = await checkPagePermission(storeId, "BILLING_MANAGE");
  if (!ctx.allowed) return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="manage billing and subscriptions" />;

  const [plans, state, products, staff, invoices] = await Promise.all([
    prisma.plan.findMany({ orderBy: { priceInPaise: "asc" } }),
    loadPlanState(storeId),
    prisma.product.count({ where: { storeId, deletedAt: null } }),
    prisma.storeMember.count({ where: { storeId, isActive: true } }),
    prisma.billingInvoice.findMany({ where: { storeId }, orderBy: { issuedAt: "desc" }, take: 50 }),
  ]);
  const sub = state?.sub ?? null;
  const limits = parseEntitlements(sub?.plan.entitlements);
  const waiting = Boolean(state?.waitingSince && Date.now() - state.waitingSince.getTime() < 15 * 60_000);

  return (
    <div className="max-w-4xl space-y-6">
      <h1 className="text-3xl font-extrabold text-neutral-900">Plan and payments</h1>
      <BillingConsole
        storeId={storeId}
        taxNote={taxNote()}
        plans={plans.map((p) => ({
          id: p.id, name: p.name, features: Array.isArray(p.features) ? (p.features as string[]) : [],
          monthly: planAmounts(p, "MONTHLY"), yearly: p.yearlyPriceInPaise > 0 ? planAmounts(p, "YEARLY") : null,
        }))}
        current={sub && {
          planId: sub.planId, planName: sub.plan.name, status: sub.status, cycle: sub.billingCycle === "YEARLY" ? "YEARLY" : "MONTHLY", open: isSubscriptionEntitledNow(sub),
          trialEnds: day(sub.trialEndsAt), graceEnds: day(sub.graceEndsAt), paidUntil: day(sub.currentPeriodEnd), cancelled: sub.cancelAtPeriodEnd, hasPaid: invoices.length > 0, renewalInPaise: state!.renewalInPaise,
        }}
        next={state?.next ? { ...state.next, startsAt: day(state.next.startsAt) } : null}
        waiting={waiting}
        usage={{ products, maxProducts: limits.maxProducts, staff, maxStaff: limits.maxStaff, customDomain: limits.customDomain, analyticsDays: limits.analyticsHistoryDays }}
        invoices={invoices.map((i) => ({ id: i.id, number: i.invoiceNumber, date: day(i.issuedAt)!, plan: `${i.planKey}, ${i.billingCycle === "YEARLY" ? "yearly" : "monthly"}`, gstInPaise: i.gstInPaise, totalInPaise: i.totalInPaise }))}
      />
    </div>
  );
}
