import Link from "next/link";
import { notFound } from "next/navigation";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { AnonymiseCustomer, CustomerNotes } from "@/components/dashboard/customer-tools";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { checkPagePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { formatPaise } from "@/lib/money";
import { hasStorePermission } from "@/lib/rbac";

const ORDERS = 50;
const date = (d: Date) => d.toLocaleDateString("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" });

export default async function CustomerPage({ params }: { params: Promise<{ storeId: string; customerId: string }> }) {
  const { storeId, customerId } = await params;
  const ctx = await checkPagePermission(storeId, "CUSTOMERS_READ");
  if (!ctx.allowed) return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="view customers" />;
  const c = await prisma.customer.findFirst({
    where: { id: customerId, storeId },
    include: {
      addresses: { orderBy: [{ isDefault: "desc" }, { updatedAt: "desc" }] }, orders: { where: { storeId }, orderBy: { placedAt: "desc" }, take: ORDERS, select: { id: true, orderNumber: true, placedAt: true, totalInPaise: true, status: true } },
      reviews: { where: { storeId }, orderBy: { createdAt: "desc" }, select: { id: true, rating: true, status: true, product: { select: { name: true } } } }, _count: { select: { orders: true } },
    },
  });
  if (!c) notFound();
  const base = `/dashboard/stores/${storeId}`;
  const canWrite = hasStorePermission(ctx.role, "CUSTOMERS_WRITE") && !c.deletedAt;
  const card = "rounded-xl border border-neutral-200 bg-white p-5 text-sm";
  const title = "mb-3 text-base font-bold";
  return (
    <div className="max-w-4xl space-y-5">
      <div>
        <Link href={`${base}/customers`} className="text-sm underline">All customers</Link>
        <h1 className="mt-1 text-2xl font-extrabold text-neutral-900">{c.name || c.email || c.phone || "No name"}</h1>
        <p className="text-sm text-neutral-600">{c.hasAccount ? "Has an account" : "Guest"} since {date(c.createdAt)}{c.status === "BLOCKED" && ", blocked"}</p>
      </div>
      <div className="grid gap-5 md:grid-cols-2">
        <section className={card}>
          <h2 className={title}>Contact</h2>
          <p>{c.email ? <a href={`mailto:${c.email}`} className="underline">{c.email}</a> : "No email"}{c.emailVerifiedAt && " (confirmed)"}</p>
          <p>{c.phone ? <a href={`tel:${c.phone}`} className="underline">{c.phone}</a> : "No phone"}</p>
          <p className="mt-2">{c.acceptsMarketing ? `Agreed to marketing messages${c.marketingConsentAt ? ` on ${date(c.marketingConsentAt)}` : ""}.` : "Did not agree to marketing messages."}</p>
          {c.lastLoginAt && <p>Last signed in on {date(c.lastLoginAt)}.</p>}
        </section>
        <section className={card}>
          <h2 className={title}>Addresses</h2>
          {c.addresses.length === 0 && <p>None saved.</p>}
          <ul className="space-y-3">{c.addresses.map((a) => <li key={a.id}>{[a.recipientName, a.addressLine, a.addressLine2, a.landmark, `${a.city} ${a.pincode}`, a.state].filter(Boolean).join(", ")}{a.isDefault && " (default)"}</li>)}</ul>
        </section>
      </div>
      <section className={card}>
        <h2 className={title}>Orders ({c._count.orders})</h2>
        {c.orders.length === 0 && <p>No orders yet.</p>}
        <ul className="divide-y divide-neutral-100">
          {c.orders.map((o) => (
            <li key={o.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
              {hasStorePermission(ctx.role, "ORDERS_READ") ? <Link href={`${base}/orders/${o.id}`} className="font-medium underline">{o.orderNumber}</Link> : <span>{o.orderNumber}</span>}
              <span>{date(o.placedAt)}</span><span>{formatPaise(o.totalInPaise)}</span><StatusBadge status={o.status} />
            </li>
          ))}
        </ul>
        {c._count.orders > ORDERS && <p className="mt-3">The newest {ORDERS} are shown. <Link href={`${base}/orders?q=${encodeURIComponent(c.email ?? c.phone ?? "")}`} className="underline">Show all</Link></p>}
      </section>
      {c.reviews.length > 0 && (
        <section className={card}>
          <h2 className={title}>Reviews</h2>
          <ul className="space-y-1">{c.reviews.map((r) => <li key={r.id}>{r.product.name}: {r.rating} of 5 stars, {r.status === "APPROVED" ? "public" : r.status === "PENDING" ? "waiting" : "not public"}</li>)}</ul>
        </section>
      )}
      {canWrite && <section className={card}><h2 className={title}>For your team only</h2><CustomerNotes storeId={storeId} customerId={c.id} notes={c.notes ?? ""} tags={c.tags} blocked={c.status === "BLOCKED"} hasAccount={c.hasAccount} /></section>}
      {hasStorePermission(ctx.role, "STORE_DELETE") && !c.deletedAt && <section className={card}><h2 className={title}>Remove personal details</h2><AnonymiseCustomer storeId={storeId} customerId={c.id} /></section>}
    </div>
  );
}
