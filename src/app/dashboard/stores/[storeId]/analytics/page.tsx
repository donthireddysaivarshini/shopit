import Link from "next/link";
import type { ReactNode } from "react";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { RevenueChart } from "@/components/dashboard/analytics/revenue-chart";
import { KpiCards } from "@/components/dashboard/kpi-cards";
import { checkPagePermission } from "@/lib/dal";
import { getStoreEntitlements } from "@/lib/entitlements";
import { formatPaise } from "@/lib/money";
import { loadKpis } from "@/lib/reports/kpis";
import { lastDays, readPeriod, today } from "@/lib/reports/period";
import { buyerCounts, cityReport, discountReport, funnelReport, orderCounts, productReport, salesReport } from "@/lib/reports/reports";

const TOP = 10;
const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { dateStyle: "medium", timeZone: "UTC" });
const share = (part: number, whole: number) => (whole > 0 ? `${((part / whole) * 100).toFixed(1)}%` : "");

export default async function AnalyticsPage({ params, searchParams }: { params: Promise<{ storeId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ storeId }, sp] = await Promise.all([params, searchParams]);
  const ctx = await checkPagePermission(storeId, "ANALYTICS_VIEW");
  if (!ctx.allowed) return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="view analytics" />;
  const { entitlements } = await getStoreEntitlements(storeId);
  const p = readPeriod(sp, entitlements.analyticsHistoryDays);
  const [kpis, sales, orders, products, discounts, cities, buyers, funnel] = await Promise.all([
    loadKpis(storeId, p), salesReport(storeId, p), orderCounts(storeId, p), productReport(storeId, p, TOP), discountReport(storeId, p, TOP), cityReport(storeId, p, TOP), buyerCounts(storeId, p), funnelReport(storeId, p),
  ]);
  const base = `/dashboard/stores/${storeId}/analytics`;
  const file = (report: string) => `/api/stores/${storeId}/reports/${report}?from=${p.from}&to=${p.to}`;
  const panel = (title: string, body: ReactNode, report?: string) => (
    <section className="rounded-xl border border-neutral-200 bg-white p-5 text-sm">
      <div className="mb-4 flex items-baseline justify-between gap-3"><h2 className="text-base font-bold">{title}</h2>{report && <a href={file(report)} className="text-xs underline" aria-label={`Download ${title.toLowerCase()} as CSV`}>Download CSV</a>}</div>
      {body}
    </section>
  );
  const table = (head: string[], rows: (string | number)[][], empty: string) => rows.length === 0 ? <p className="text-neutral-600">{empty}</p> : (
    <div className="overflow-x-auto"><table className="w-full">
      <thead className="text-left text-neutral-600"><tr>{head.map((h, i) => <th key={h} scope="col" className={`pb-2 font-medium ${i > 0 ? "text-right" : ""}`}>{h}</th>)}</tr></thead>
      <tbody className="divide-y divide-neutral-100">{rows.map((r, n) => <tr key={n}>{r.map((v, i) => <td key={i} className={`py-2 ${i > 0 ? "text-right tabular-nums" : "pr-3"}`}>{v}</td>)}</tr>)}</tbody>
    </table></div>
  );
  const facts = (rows: [string, string | number][]) => <dl className="space-y-2">{rows.map(([k, v]) => <div key={k} className="flex justify-between gap-4"><dt>{k}</dt><dd className="tabular-nums">{v}</dd></div>)}</dl>;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-extrabold text-neutral-900">Analytics</h1>
        <p className="mt-1 text-sm text-neutral-600">{day(p.from)} to {day(p.to)}, against the {p.days === 1 ? "day" : `${p.days} days`} before</p>
      </div>
      <div className="flex flex-wrap items-end gap-3 text-sm">
        {([1, 7, 30, 90] as const).filter((n) => n <= entitlements.analyticsHistoryDays).map((n) => {
          const r = lastDays(n);
          const active = r.from === p.from && r.to === p.to;
          return <Link key={n} href={`${base}?from=${r.from}&to=${r.to}`} aria-current={active ? "page" : undefined} className={`rounded-lg border px-3 py-2 ${active ? "border-black bg-black text-white" : "border-neutral-300 bg-white"}`}>{n === 1 ? "Today" : `${n} days`}</Link>;
        })}
        <form method="GET" className="flex flex-wrap items-end gap-3">
          <label>From<input type="date" name="from" defaultValue={p.from} max={today()} className="mt-1 block rounded-lg border border-neutral-300 bg-white px-3 py-1.5" /></label>
          <label>To<input type="date" name="to" defaultValue={p.to} max={today()} className="mt-1 block rounded-lg border border-neutral-300 bg-white px-3 py-1.5" /></label>
          <button type="submit" className="rounded-lg border border-neutral-300 bg-white px-4 py-2 font-semibold">Show</button>
        </form>
      </div>
      {p.shortened && <p role="status" className="text-sm">Your plan shows the last {entitlements.analyticsHistoryDays} days.</p>}
      <KpiCards items={kpis} />
      {panel("Sales", (
        <div className="space-y-5">
          <RevenueChart series={sales.days.map((d) => ({ date: d.day, revenueInPaise: d.net }))} />
          {facts([["Items", formatPaise(sales.sum.items)], ["Discounts", `- ${formatPaise(sales.sum.discounts)}`], ["Delivery and cash on delivery fee", formatPaise(sales.sum.delivery)], ["Total received", formatPaise(sales.sum.total)], ["Refunds paid", `- ${formatPaise(sales.sum.refunds)}`], ["Net sales", formatPaise(sales.sum.net)], ["Tax included in the total", formatPaise(sales.sum.tax)]])}
          <p className="text-xs text-neutral-600">An order counts on the day it was placed, once it is paid online or its cash was collected. A refund counts on the day it was paid.{orders.toCollect > 0 && ` ${formatPaise(orders.toCollect)} of cash on delivery is still to be collected and is not included.`}</p>
        </div>
      ), "sales")}
      <div className="grid gap-6 lg:grid-cols-2">
        {panel("Orders", facts([["Orders placed", orders.placed], ["Paid online or by hand", orders.prepaid], ["Cash on delivery", orders.cod], ["Cancelled", orders.cancelled], ["Came back undelivered", orders.returnedToSeller]]))}
        {panel("Shop visits", !funnel ? <p className="text-neutral-600">No visits were recorded in these days, so there is nothing to compare.</p> : (
          <>
            {facts([["Visits", funnel.visits], ["Looked at a product", `${funnel.product} (${share(funnel.product, funnel.visits)})`], ["Put something in the bag", `${funnel.bag} (${share(funnel.bag, funnel.visits)})`], ["Went to checkout", `${funnel.checkout} (${share(funnel.checkout, funnel.visits)})`], ["Orders in the shop", `${funnel.purchase} (${share(funnel.purchase, funnel.visits)})`]])}
            <p className="mt-4 text-xs text-neutral-600">Counted by your own shop, without outside services. Browsers that block it are missing.</p>
          </>
        ))}
        {panel("Best-selling products", table(["Product", "Units", "Revenue", "Views"], products.map((r) => [r.variant ? `${r.name} (${r.variant})` : r.name, r.units, formatPaise(r.revenue), r.views ?? 0]), "Nothing was sold in these days."), "products")}
        {panel("Customers", facts([["Buyers", buyers.buyers], ["Of them, bought before", `${buyers.returning}${buyers.buyers > 0 ? ` (${share(buyers.returning, buyers.buyers)})` : ""}`], ["New", buyers.buyers - buyers.returning]]))}
        {panel("Discounts", table(["Code", "Uses", "Given", "Revenue"], discounts.map((r) => [r.code, r.uses, formatPaise(r.given), formatPaise(r.revenue)]), "No discount was used in these days."), "discounts")}
        {panel("Cities", table(["City", "Orders", "Revenue"], cities.map((r) => [r.city, r.orders, formatPaise(r.revenue)]), "No orders in these days."), "cities")}
      </div>
      <p className="text-xs text-neutral-600">Tables show the first {TOP} rows; the files contain all.</p>
    </div>
  );
}
