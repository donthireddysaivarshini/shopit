import Link from "next/link";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { countCustomers, CUSTOMER_SORTS, customerQuery, customerTags, listCustomers, readCustomerFilter } from "@/lib/customers/crm";
import { checkPagePermission } from "@/lib/dal";
import { formatPaise } from "@/lib/money";

const PAGE_SIZE = 25;
const box = "mt-1 block rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900";

export default async function CustomersPage({ params, searchParams }: { params: Promise<{ storeId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ storeId }, sp] = await Promise.all([params, searchParams]);
  const ctx = await checkPagePermission(storeId, "CUSTOMERS_READ");
  if (!ctx.allowed) return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="view customers" />;
  const filter = readCustomerFilter(sp);
  const [total, tags] = await Promise.all([countCustomers(storeId, filter), customerTags(storeId)]);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(pages, Math.max(1, Math.floor(Number(sp.page)) || 1));
  const customers = await listCustomers(storeId, filter, { skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE });
  const base = `/dashboard/stores/${storeId}/customers`;
  const filtered = Boolean(filter.q || filter.kind || filter.consent || filter.tag);
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-extrabold text-neutral-900">Customers</h1>
          <p className="mt-0.5 text-sm text-neutral-600">{total === 1 ? "1 customer" : `${total} customers`}</p>
        </div>
        <a href={`/api/stores/${storeId}/customers/export?${customerQuery(filter)}`} className="rounded-lg border border-neutral-300 bg-white px-3.5 py-2 text-sm font-semibold hover:bg-neutral-50">Export all {filtered ? "that fit" : ""} (CSV)</a>
      </div>
      <form method="GET" className="flex flex-wrap items-end gap-3 text-sm">
        <label className="min-w-56 flex-1">Search<input type="search" name="q" defaultValue={filter.q} placeholder="Name, email or phone" className={`${box} w-full`} /></label>
        <label>Kind<select name="kind" defaultValue={filter.kind} className={box}><option value="">All</option><option value="account">With account</option><option value="guest">Guests</option></select></label>
        {tags.length > 0 && <label>Tag<select name="tag" defaultValue={filter.tag} className={box}><option value="">All</option>{tags.map((t) => <option key={t}>{t}</option>)}</select></label>}
        <label>Sort by<select name="sort" defaultValue={filter.sort} className={box}>{Object.entries(CUSTOMER_SORTS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <label className="flex items-center gap-2 py-2"><input type="checkbox" name="consent" value="1" defaultChecked={filter.consent} /> Agreed to marketing</label>
        <button type="submit" className="rounded-lg border border-neutral-300 bg-white px-4 py-2 font-semibold hover:bg-neutral-50">Apply</button>
        {filtered && <Link href={base} className="py-2 underline">Clear</Link>}
      </form>
      {customers.length === 0 ? (
        <p className="rounded-xl border border-dashed border-neutral-300 p-12 text-center text-sm text-neutral-600">{filtered ? "Nobody fits this filter." : "Everybody who orders or makes an account appears here."}</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-neutral-200 bg-white">
          <table className="w-full text-sm">
            <thead className="border-b border-neutral-200 bg-neutral-50 text-left text-neutral-600"><tr>{["Customer", "Phone", "Orders", "Spent", "Last order"].map((h) => <th key={h} scope="col" className="px-4 py-3 font-medium">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-neutral-100">
              {customers.map((c) => (
                <tr key={c.id}>
                  <td className="px-4 py-3">
                    <Link href={`${base}/${c.id}`} prefetch={false} className="font-medium underline underline-offset-4">{c.name || c.email || c.phone || "No name"}</Link>
                    <span className="block text-xs text-neutral-600">{[c.email, c.hasAccount ? "account" : "guest", c.status === "BLOCKED" && "blocked", ...c.tags].filter(Boolean).join(", ")}</span>
                  </td>
                  <td className="px-4 py-3">{c.phone}</td>
                  <td className="px-4 py-3">{c.orders}</td>
                  <td className="px-4 py-3">{formatPaise(c.spentInPaise)}</td>
                  <td className="px-4 py-3">{c.lastOrderAt ? c.lastOrderAt.toLocaleDateString("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" }) : "None"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {pages > 1 && (
        <nav aria-label="Pages" className="flex items-center gap-4 text-sm">
          {page > 1 && <Link href={`${base}?${customerQuery(filter, { page: String(page - 1) })}`} className="underline">Previous</Link>}
          <span>Page {page} of {pages}</span>
          {page < pages && <Link href={`${base}?${customerQuery(filter, { page: String(page + 1) })}`} className="underline">Next</Link>}
        </nav>
      )}
    </div>
  );
}
