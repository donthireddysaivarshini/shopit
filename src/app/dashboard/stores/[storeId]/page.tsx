import Link from "next/link";
import { checkPagePermission } from "@/lib/dal";
import { hasStorePermission, getRoleLabel } from "@/lib/rbac";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { LaunchChecklist } from "@/components/dashboard/launch-checklist";
import { loadReadiness } from "@/lib/launch";
import { prisma } from "@/lib/db";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { previewPath } from "@/lib/preview";
import { getStorefrontUrl } from "@/lib/storefront-url";
import { fadeUpIn, liftCard } from "@/lib/design-tokens";
import clsx from "clsx";

export default async function StoreOverviewPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const ctx = await checkPagePermission(storeId, "DASHBOARD_VIEW");
  if (!ctx.allowed) {
    return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="view store overview" />;
  }
  const { store, role } = ctx;

  const [readiness, productCount, orderCount] = await Promise.all([
    store.status !== "ACTIVE" && hasStorePermission(role, "THEME_WRITE") ? loadReadiness(storeId) : null,
    prisma.product.count({ where: { storeId } }),
    prisma.order.count({ where: { storeId } }),
  ]);

  return (
    <div>
      <div className="mb-8 flex items-start justify-between">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-3xl font-extrabold text-neutral-900">{store.name}</h1>
            <StatusBadge status={store.status} />
            <span className="rounded-full bg-neutral-100 px-2.5 py-0.5 text-xs font-semibold text-neutral-600">
              {getRoleLabel(role)}
            </span>
          </div>
          <p className="mt-1 text-sm text-neutral-500">
            <a
              href={getStorefrontUrl(store.subdomain)}
              target="_blank"
              rel="noreferrer"
              className="font-medium text-brand-700 underline decoration-brand-300 underline-offset-2"
            >
              {getStorefrontUrl(store.subdomain)}
            </a>{" "}
            ·{" "}
            <a href={previewPath(store.id)} target="_blank" rel="noreferrer" className="underline">
              Preview
            </a>
          </p>
        </div>
      </div>

      {readiness && (
        <div className={clsx("mb-8 rounded-2xl border border-neutral-300 bg-neutral-50 p-5", fadeUpIn)}>
          <h2 className="mb-4 text-base font-bold text-neutral-900">Get your store live</h2>
          <LaunchChecklist storeId={storeId} readiness={readiness} doneToo={false} />
          <Link href={`/dashboard/stores/${storeId}/onboarding${readiness.canGoLive ? "?step=8" : ""}`} className="mt-4 inline-block text-sm font-bold underline">{readiness.canGoLive ? "Everything is ready: go live" : "Open the setup wizard"}</Link>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-4">
        {hasStorePermission(role, "CATALOG_READ") && (
          <NavCard href={`/dashboard/stores/${storeId}/products`} title="Products" value={String(productCount)} />
        )}
        {hasStorePermission(role, "ORDERS_READ") && (
          <NavCard href={`/dashboard/stores/${storeId}/orders`} title="Orders" value={String(orderCount)} />
        )}
        {hasStorePermission(role, "THEME_WRITE") && (
          <NavCard href={`/dashboard/stores/${storeId}/customize`} title="Customize" value="Theme" />
        )}
        {hasStorePermission(role, "BILLING_MANAGE") && (
          <NavCard href={`/dashboard/stores/${storeId}/billing`} title="Billing" value={store.subscription?.status ?? "None"} />
        )}
        {hasStorePermission(role, "DOMAINS_READ") && (
          <NavCard href={`/dashboard/stores/${storeId}/settings`} title="Settings" value="Domain" />
        )}
        {hasStorePermission(role, "CATALOG_READ") && (
          <NavCard href={`/dashboard/stores/${storeId}/custom-fields`} title="Custom fields" value="Attributes" />
        )}
        {hasStorePermission(role, "CATALOG_READ") && (
          <NavCard href={`/dashboard/stores/${storeId}/categories`} title="Categories" value="Organize" />
        )}
        {hasStorePermission(role, "ANALYTICS_VIEW") && (
          <NavCard href={`/dashboard/stores/${storeId}/analytics`} title="Analytics" value="Insights" />
        )}
        {hasStorePermission(role, "DISCOUNTS_WRITE") && (
          <NavCard href={`/dashboard/stores/${storeId}/discounts`} title="Discounts" value="Codes" />
        )}
        {hasStorePermission(role, "STAFF_MANAGE") && (
          <NavCard href={`/dashboard/stores/${storeId}/staff`} title="Staff" value="Team" />
        )}
        {hasStorePermission(role, "ACTIVITY_VIEW") && (
          <NavCard href={`/dashboard/stores/${storeId}/activity`} title="Activity" value="Audit log" />
        )}
      </div>
    </div>
  );
}

function NavCard({ href, title, value }: { href: string; title: string; value: string }) {
  return (
    <Link
      href={href}
      className={clsx("rounded-2xl border border-neutral-200 bg-white p-5 shadow-lift", liftCard)}
    >
      <p className="text-xs font-semibold uppercase tracking-wide text-neutral-400">{title}</p>
      <p className="mt-1 text-lg font-bold text-neutral-900">{value}</p>
    </Link>
  );
}
