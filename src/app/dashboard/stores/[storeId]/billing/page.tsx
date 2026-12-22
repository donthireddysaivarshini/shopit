import { checkPagePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { getStoreEntitlements } from "@/lib/entitlements";
import { syncExpiredSubscriptionState } from "@/lib/actions/billing-actions";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { BillingConsole } from "@/components/dashboard/billing-console";

export default async function BillingPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const ctx = await checkPagePermission(storeId, "BILLING_MANAGE");
  if (!ctx.allowed) {
    return (
      <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="manage billing and subscriptions" />
    );
  }

  await syncExpiredSubscriptionState(storeId);

  const [plans, sub, entInfo, productCount, staffCount, invoices] = await Promise.all([
    prisma.plan.findMany({ orderBy: { priceInPaise: "asc" } }),
    prisma.subscription.findUnique({ where: { storeId }, include: { plan: true } }),
    getStoreEntitlements(storeId),
    prisma.product.count({ where: { storeId, deletedAt: null } }),
    prisma.storeMember.count({ where: { storeId, isActive: true } }),
    prisma.billingInvoice.findMany({
      where: { storeId },
      orderBy: { issuedAt: "desc" },
      take: 25,
    }),
  ]);

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h1 className="text-3xl font-extrabold text-neutral-900">Billing &amp; Plan</h1>
        <p className="mt-1 text-sm text-neutral-500">
          Manage your Shopit subscription via Razorpay Subscriptions, coupons, and GST invoices.
        </p>
      </div>

      <BillingConsole
        storeId={storeId}
        plans={plans.map((p) => ({
          id: p.id,
          key: p.key,
          name: p.name,
          priceInPaise: p.priceInPaise,
          yearlyPriceInPaise: p.yearlyPriceInPaise,
          features: Array.isArray(p.features) ? (p.features as string[]) : [],
        }))}
        subscription={
          sub
            ? {
                planId: sub.planId,
                planName: sub.plan.name,
                status: sub.status,
                billingCycle: sub.billingCycle,
                trialEndsAt: sub.trialEndsAt?.toISOString() ?? null,
                graceEndsAt: sub.graceEndsAt?.toISOString() ?? null,
                currentPeriodEnd: sub.currentPeriodEnd?.toISOString() ?? null,
                cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
              }
            : null
        }
        usage={{
          products: productCount,
          maxProducts: entInfo.entitlements.maxProducts,
          staff: staffCount,
          maxStaff: entInfo.entitlements.maxStaff,
          customDomainAllowed: entInfo.entitlements.customDomain,
        }}
        invoices={invoices.map((inv) => ({
          id: inv.id,
          invoiceNumber: inv.invoiceNumber,
          planKey: inv.planKey,
          billingCycle: inv.billingCycle,
          subtotalInPaise: inv.subtotalInPaise,
          discountInPaise: inv.discountInPaise,
          gstInPaise: inv.gstInPaise,
          totalInPaise: inv.totalInPaise,
          status: inv.status,
          issuedAt: inv.issuedAt.toISOString(),
        }))}
      />
    </div>
  );
}
