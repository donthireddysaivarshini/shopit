import { countCustomers, listCustomers, readCustomerFilter, type CustomerFilter } from "@/lib/customers/crm";
import { requireStorePermission } from "@/lib/dal";
import { csvResponse, csvStream, rupees } from "@/lib/orders";
import { today } from "@/lib/reports/period";

export const dynamic = "force-dynamic";

const PAGE = 500;
const COLUMNS = ["Name", "Email", "Phone", "Account", "Marketing consent", "Tags", "Orders", "Spent (INR)", "Last order (India)", "Customer since (India)"];

async function* pages(storeId: string, filter: CustomerFilter): AsyncGenerator<unknown[][]> {
  const total = await countCustomers(storeId, filter);
  for (let skip = 0; skip < total; skip += PAGE) {
    yield (await listCustomers(storeId, filter, { skip, take: PAGE })).map((c) => [c.name, c.email, c.phone, c.hasAccount ? "yes" : "guest", c.acceptsMarketing ? "yes" : "no", c.tags.join("; "), c.orders, rupees(c.spentInPaise), c.lastOrderAt ? today(c.lastOrderAt) : "", today(c.createdAt)]);
  }
}

/** Every customer that fits the filter; nothing is cut off. */
export async function GET(request: Request, context: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await context.params;
  const { store } = await requireStorePermission(storeId, "CUSTOMERS_READ");
  const filter = readCustomerFilter(Object.fromEntries(new URL(request.url).searchParams));
  return csvResponse(csvStream(COLUMNS, pages(storeId, { ...filter, sort: "new" })), `${store.subdomain}-customers.csv`);
}
