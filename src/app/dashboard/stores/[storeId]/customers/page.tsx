import { checkPagePermission } from "@/lib/dal";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { getStoreCustomersCrm } from "@/lib/analytics";
import { formatPaise } from "@/lib/money";

export default async function CustomersPage({
  params,
  searchParams,
}: {
  params: Promise<{ storeId: string }>;
  searchParams: Promise<{ q?: string }>;
}) {
  const { storeId } = await params;
  const sp = await searchParams;
  const ctx = await checkPagePermission(storeId, "CUSTOMERS_READ");
  if (!ctx.allowed) {
    return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="view customers" />;
  }

  const q = (sp.q ?? "").trim();
  const customers = await getStoreCustomersCrm(storeId, q);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-extrabold text-neutral-900">Customers</h1>
          <p className="mt-1 text-sm text-neutral-500">{customers.length} customer(s)</p>
        </div>
        <a
          href={`/api/stores/${storeId}/customers/export${q ? `?q=${encodeURIComponent(q)}` : ""}`}
          className="rounded-xl border border-neutral-300 bg-white px-3.5 py-2 text-xs font-semibold text-neutral-700 hover:bg-neutral-50"
        >
          Export CSV
        </a>
      </div>

      <form method="GET" className="flex max-w-md gap-2">
        <input
          type="search"
          name="q"
          defaultValue={q}
          placeholder="Search name, phone, or email..."
          className="flex-1 rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900"
        />
        <button
          type="submit"
          className="rounded-xl border border-neutral-300 bg-white px-4 py-2 text-xs font-semibold text-neutral-700 hover:bg-neutral-50"
        >
          Search
        </button>
      </form>

      {customers.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-neutral-300 p-12 text-center text-neutral-500">
          No customers yet.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-neutral-200 bg-white shadow-lift">
          <table className="w-full text-sm">
            <thead className="border-b border-neutral-200 bg-neutral-50 text-left text-xs uppercase text-neutral-500">
              <tr>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Phone</th>
                <th className="px-4 py-3">Orders</th>
                <th className="px-4 py-3">Total Spend</th>
                <th className="px-4 py-3">Last Order</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {customers.map((c) => (
                <tr key={c.id}>
                  <td className="px-4 py-3">
                    <p className="font-medium text-neutral-900">{c.name}</p>
                    {c.email && <p className="text-xs text-neutral-500">{c.email}</p>}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs">{c.phone}</td>
                  <td className="px-4 py-3">{c.orderCount}</td>
                  <td className="px-4 py-3 font-semibold">{formatPaise(c.totalSpendInPaise)}</td>
                  <td className="px-4 py-3 text-xs text-neutral-500">
                    {c.lastOrderAt ? c.lastOrderAt.toLocaleDateString("en-IN") : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
