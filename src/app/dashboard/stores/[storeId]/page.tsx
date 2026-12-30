import Link from "next/link";
import { checkPagePermission } from "@/lib/dal";
import { hasStorePermission, getRoleLabel } from "@/lib/rbac";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { LaunchChecklist } from "@/components/dashboard/launch-checklist";
import { loadReadiness } from "@/lib/launch";
import { KpiCards } from "@/components/dashboard/kpi-cards";
import { loadAttention } from "@/lib/attention";
import { loadKpis } from "@/lib/reports/kpis";
import { lastDays } from "@/lib/reports/period";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { previewPath } from "@/lib/preview";
import { getStorefrontUrl } from "@/lib/storefront-url";
import { fadeUpIn } from "@/lib/design-tokens";
import clsx from "clsx";

const PERIODS = [1, 7, 30] as const;

export default async function StoreOverviewPage({ params, searchParams }: { params: Promise<{ storeId: string }>; searchParams: Promise<{ days?: string }> }) {
  const { storeId } = await params;
  const ctx = await checkPagePermission(storeId, "DASHBOARD_VIEW");
  if (!ctx.allowed) {
    return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="view store overview" />;
  }
  const { store, role } = ctx;

  const wanted = (await searchParams).days;
  const days = PERIODS.find((n) => String(n) === wanted) ?? 7;
  const [readiness, attention, kpis] = await Promise.all([
    store.status !== "ACTIVE" && hasStorePermission(role, "THEME_WRITE") ? loadReadiness(storeId) : null,
    loadAttention(storeId, role),
    hasStorePermission(role, "ANALYTICS_VIEW") ? loadKpis(storeId, lastDays(days)) : [],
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

      {hasStorePermission(role, "ANALYTICS_VIEW") && (
        <section className="mb-8 space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <h2 className="mr-3 text-lg font-bold">Sales</h2>
            {PERIODS.map((n) => <Link key={n} href={`/dashboard/stores/${storeId}?days=${n}`} aria-current={n === days ? "page" : undefined} className={`rounded-lg border px-3 py-1.5 ${n === days ? "border-black bg-black text-white" : "border-neutral-300 bg-white"}`}>{n === 1 ? "Today" : `${n} days`}</Link>)}
          </div>
          <KpiCards items={kpis} />
        </section>
      )}

      <section className="space-y-3">
        <h2 className="text-lg font-bold">To do</h2>
        {attention.length === 0 ? <p className="text-sm text-neutral-600">Nothing is waiting for you.</p> : (
          <ul className="space-y-2 text-sm">
            {attention.map((a) => <li key={a.id}><Link href={a.href} className="flex justify-between gap-4 rounded-xl border border-neutral-200 bg-white px-4 py-3 hover:border-black"><span>{a.problem && <strong>Problem: </strong>}{a.text}</span><span aria-hidden>→</span></Link></li>)}
          </ul>
        )}
      </section>
    </div>
  );
}
