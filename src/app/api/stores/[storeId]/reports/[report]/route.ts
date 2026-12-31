import { requireStorePermission } from "@/lib/dal";
import { getStoreEntitlements } from "@/lib/entitlements";
import { csvResponse, csvStream, rupees } from "@/lib/orders";
import { readPeriod } from "@/lib/reports/period";
import { cityReport, discountReport, productReport, salesReport } from "@/lib/reports/reports";

export const dynamic = "force-dynamic";

const ALL = 50_000;
async function* once(rows: unknown[][]): AsyncGenerator<unknown[][]> {
  yield rows;
}

/** The tables of the analytics page as files, with the same numbers. */
export async function GET(request: Request, context: { params: Promise<{ storeId: string; report: string }> }) {
  const { storeId, report } = await context.params;
  const { store } = await requireStorePermission(storeId, "ANALYTICS_VIEW");
  const p = readPeriod(Object.fromEntries(new URL(request.url).searchParams), (await getStoreEntitlements(storeId)).entitlements.analyticsHistoryDays);
  const file = (header: string[], rows: unknown[][]) => csvResponse(csvStream(header, once(rows)), `${store.subdomain}-${report}-${p.from}-${p.to}.csv`);
  switch (report) {
    case "sales":
      return file(["Day", "Orders", "Items (INR)", "Discounts (INR)", "Delivery and COD fee (INR)", "Total (INR)", "Tax included (INR)", "Refunds (INR)", "Net (INR)"], (await salesReport(storeId, p)).days.map((d) => [d.day, d.orders, ...[d.items, d.discounts, d.delivery, d.total, d.tax, d.refunds, d.net].map(rupees)]));
    case "products":
      return file(["Product", "Options", "Units", "Revenue (INR)", "Views of the product"], (await productReport(storeId, p, ALL)).map((r) => [r.name, r.variant, r.units, rupees(r.revenue), r.views]));
    case "discounts":
      return file(["Code", "Uses", "Discount given (INR)", "Revenue (INR)"], (await discountReport(storeId, p, ALL)).map((r) => [r.code, r.uses, rupees(r.given), rupees(r.revenue)]));
    case "cities":
      return file(["City", "Orders", "Revenue (INR)"], (await cityReport(storeId, p, ALL)).map((r) => [r.city, r.orders, rupees(r.revenue)]));
    default:
      return new Response("Not found", { status: 404 });
  }
}
