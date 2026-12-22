import { checkPagePermission } from "@/lib/dal";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { getRevenueSeries, getTopProducts, getLowStockProducts } from "@/lib/analytics";
import { RevenueChart } from "@/components/dashboard/analytics/revenue-chart";
import { TopProductsTable } from "@/components/dashboard/analytics/top-products-table";
import { LowStockAlerts } from "@/components/dashboard/analytics/low-stock-alerts";
import { formatPaise } from "@/lib/money";

export default async function AnalyticsPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const ctx = await checkPagePermission(storeId, "ANALYTICS_VIEW");
  if (!ctx.allowed) {
    return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="view analytics" />;
  }

  const [series, topProducts, lowStock] = await Promise.all([
    getRevenueSeries(storeId, 30),
    getTopProducts(storeId, 5),
    getLowStockProducts(storeId, 5),
  ]);

  const totalRevenue = series.reduce((sum, point) => sum + point.revenueInPaise, 0);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-extrabold text-neutral-900">Analytics</h1>
        <p className="mt-1 text-sm text-neutral-500">Last 30 days</p>
      </div>

      <section className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-lift">
        <div className="mb-4 flex items-baseline justify-between">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">Revenue</h2>
          <p className="text-2xl font-extrabold text-neutral-900">{formatPaise(totalRevenue)}</p>
        </div>
        <RevenueChart series={series} />
      </section>

      <div className="grid gap-6 sm:grid-cols-2">
        <section className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-lift">
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-neutral-500">Top products</h2>
          <TopProductsTable rows={topProducts} />
        </section>

        <section className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-lift">
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-neutral-500">Low stock alerts</h2>
          <LowStockAlerts storeId={storeId} products={lowStock} />
        </section>
      </div>
    </div>
  );
}
