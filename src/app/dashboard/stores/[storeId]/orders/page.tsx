import Link from "next/link";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { OrderTable } from "@/components/dashboard/order-table";
import { checkPagePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { filterQuery, ORDER_FILTERS, ORDER_TABS, orderWhere, readOrderFilter } from "@/lib/orders/list";
import { DELIVERY_WORDS, merchantNextStep, merchantStatus, PAYMENT_WORDS } from "@/lib/orders/states";
import { hasStorePermission } from "@/lib/rbac";

const PAGE_SIZE = 20;
const box = "rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900";
const button = "rounded-lg border border-neutral-300 bg-white px-3.5 py-2 text-sm font-semibold hover:bg-neutral-50";
const words = (key: string) => key.charAt(0) + key.slice(1).toLowerCase().replace(/_/g, " ");

export default async function OrdersPage({ params, searchParams }: { params: Promise<{ storeId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ storeId }, sp] = await Promise.all([params, searchParams]);
  const ctx = await checkPagePermission(storeId, "ORDERS_READ");
  if (!ctx.allowed) return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="view orders" />;
  const canFulfill = hasStorePermission(ctx.role, "ORDERS_FULFILL");

  const filter = readOrderFilter(sp);
  const where = orderWhere(storeId, filter);
  const total = await prisma.order.count({ where });
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(pages, Math.max(1, Math.floor(Number(sp.page)) || 1));
  const [orders, ...counts] = await Promise.all([
    prisma.order.findMany({ where, orderBy: [{ placedAt: "desc" }, { id: "desc" }], include: { items: { select: { quantity: true } } }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE }),
    ...(["TO_CONFIRM", "TO_PACK", "NEEDS_REFUND"] as const).map((tab) => prisma.order.count({ where: orderWhere(storeId, { ...readOrderFilter({}), tab }) })),
  ]);
  const toRefund = new Set((await prisma.order.findMany({ where: { AND: [orderWhere(storeId, { ...readOrderFilter({}), tab: "NEEDS_REFUND" }), { id: { in: orders.map((o) => o.id) } }] }, select: { id: true } })).map((o) => o.id));
  const waiting: Record<string, number> = { TO_CONFIRM: counts[0], TO_PACK: counts[1], NEEDS_REFUND: counts[2] };
  const base = `/dashboard/stores/${storeId}/orders`;
  const query = filterQuery(filter);
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Kolkata" });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-extrabold text-neutral-900">Orders</h1>
          <p className="mt-0.5 text-sm text-neutral-600">{total === 1 ? "1 order" : `${total} orders`}</p>
        </div>
        {canFulfill && <Link href={`${base}/new`} prefetch={false} className="rounded-lg bg-neutral-900 px-3.5 py-2 text-sm font-semibold text-white hover:bg-neutral-800">+ New manual order</Link>}
      </div>

      <nav aria-label="Orders by state" className="flex flex-wrap gap-1.5">
        {ORDER_TABS.map((tab) => (
          <Link key={tab.key} href={`${base}?${filterQuery({ ...filter, tab: tab.key })}`} prefetch={false} aria-current={filter.tab === tab.key ? "page" : undefined}
            className={`rounded-full px-3 py-1.5 text-sm font-semibold ${filter.tab === tab.key ? "bg-neutral-900 text-white" : "border border-neutral-300 bg-white text-neutral-700 hover:bg-neutral-50"}`}>
            {tab.label}{waiting[tab.key] > 0 && ` (${waiting[tab.key]})`}
          </Link>
        ))}
      </nav>

      <form method="GET" className="flex flex-wrap items-end gap-3 text-sm">
        <input type="hidden" name="tab" value={filter.tab} />
        <label className="min-w-56 flex-1">Search<input type="search" name="q" defaultValue={filter.q} placeholder="Number, name, phone, email, SKU or tracking" className={`${box} mt-1 block w-full`} /></label>
        <label>From<input type="date" name="from" defaultValue={filter.from} className={`${box} mt-1 block`} /></label>
        <label>To<input type="date" name="to" defaultValue={filter.to} className={`${box} mt-1 block`} /></label>
        {(["status", "method", "source"] as const).map((name) => (
          <label key={name}>{{ status: "Status", method: "Payment", source: "Source" }[name]}
            <select name={name} defaultValue={filter[name]} className={`${box} mt-1 block`}>
              <option value="">All</option>
              {ORDER_FILTERS[name].map((v) => <option key={v} value={v}>{v === "COD" ? "Cash on delivery" : words(v)}</option>)}
            </select>
          </label>
        ))}
        <button type="submit" className={button}>Show</button>
        {query && <Link href={base} prefetch={false} className="py-2 underline">Clear</Link>}
      </form>

      {orders.length === 0 ? (
        <p className="rounded-xl border border-dashed border-neutral-300 p-12 text-center text-neutral-600">{query ? "No order fits this filter." : "No orders yet."}</p>
      ) : (
        <OrderTable storeId={storeId} canConfirm={canFulfill} orders={orders.map((o) => ({
          id: o.id, orderNumber: o.orderNumber, placedAt: o.placedAt.toLocaleDateString("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" }), source: words(o.source), customerName: o.customerName, customerPhone: o.customerPhone,
          pieces: o.items.reduce((sum, i) => sum + i.quantity, 0), totalInPaise: o.totalInPaise, status: o.status,
          statusText: merchantStatus(o), paymentText: PAYMENT_WORDS[o.paymentStatus] ?? words(o.paymentStatus), deliveryText: DELIVERY_WORDS[o.fulfillmentStatus] ?? words(o.fulfillmentStatus),
          nextStep: merchantNextStep(o, { moneyToReturn: toRefund.has(o.id) }).title,
        }))} />
      )}

      {pages > 1 && (
        <nav aria-label="Pages" className="flex items-center gap-4 text-sm">
          {page > 1 && <Link href={`${base}?${filterQuery(filter, { page: String(page - 1) })}`} prefetch={false} className={button}>Newer</Link>}
          <span>Page {page} of {pages}</span>
          {page < pages && <Link href={`${base}?${filterQuery(filter, { page: String(page + 1) })}`} prefetch={false} className={button}>Older</Link>}
        </nav>
      )}

      <section className="grid gap-6 border-t border-neutral-200 pt-5 text-sm sm:grid-cols-2">
        <div>
          <h2 className="font-semibold">Download as a spreadsheet</h2>
          <p className="mb-3 text-neutral-600">With the filter above, all {total} of them.</p>
          <div className="flex flex-wrap gap-2">
            <a href={`/api/stores/${storeId}/orders/export?${query}`} className={button}>One row per order</a>
            <a href={`/api/stores/${storeId}/orders/export?${filterQuery(filter, { rows: "items" })}`} className={button}>One row per item</a>
          </div>
        </div>
        <form action={`/api/stores/${storeId}/reports/gstr1`} method="GET">
          <h2 className="font-semibold">GST report for your accountant</h2>
          <p className="mb-3 text-neutral-600">Invoices and credit notes of a period.</p>
          <div className="flex flex-wrap items-end gap-2">
            <label>First day<input type="date" name="from" required defaultValue={`${today.slice(0, 8)}01`} className={`${box} mt-1 block`} /></label>
            <label>Last day<input type="date" name="to" required defaultValue={today} className={`${box} mt-1 block`} /></label>
            <button type="submit" className={button}>Download</button>
          </div>
        </form>
      </section>
    </div>
  );
}
