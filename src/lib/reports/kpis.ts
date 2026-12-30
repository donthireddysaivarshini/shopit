import type { Kpi } from "@/components/dashboard/kpi-cards";
import { formatPaise } from "@/lib/money";
import { before, type Period } from "./period";
import { funnelReport, salesReport } from "./reports";

/** The four figures of the overview and of the analytics page. */
export async function loadKpis(storeId: string, p: Period): Promise<Kpi[]> {
  const old = before(p);
  const [now, then, visits, visitsThen] = await Promise.all([salesReport(storeId, p), salesReport(storeId, old), funnelReport(storeId, p), funnelReport(storeId, old)]);
  return [
    { label: "Net sales", value: formatPaise(now.sum.net), now: now.sum.net, before: then.sum.net },
    { label: "Paid orders", value: String(now.sum.orders), now: now.sum.orders, before: then.sum.orders },
    { label: "Average order", value: formatPaise(now.average), now: now.average, before: then.average },
    { label: "Visits", value: visits ? String(visits.visits) : "None yet", now: visits?.visits ?? 0, before: visitsThen?.visits ?? 0, ...(visits ? {} : { note: "No visits were recorded" }) },
  ];
}
