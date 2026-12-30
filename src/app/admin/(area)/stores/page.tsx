import Link from "next/link";
import type { Prisma, StoreStatus, SubscriptionStatus } from "@/generated/prisma/client";
import { dayOf, field, Table } from "@/components/admin/parts";
import { requireAdmin } from "@/lib/admin-auth";
import { prisma } from "@/lib/db";
import { storefrontHostLabel } from "@/lib/storefront-url";

const PER_PAGE = 50;
const STATUSES: StoreStatus[] = ["DRAFT", "ACTIVE", "SUSPENDED"];
const PLAN_STATES: SubscriptionStatus[] = ["TRIALING", "ACTIVE", "PAST_DUE", "EXPIRED", "CANCELLED", "PENDING"];

export default async function AdminStoresPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireAdmin();
  const sp = await searchParams;
  const q = (sp.q ?? "").trim().slice(0, 100);
  const status = STATUSES.find((s) => s === sp.status);
  const state = PLAN_STATES.find((s) => s === sp.state);
  const page = Math.max(1, Math.min(10_000, Number.parseInt(sp.page ?? "1", 10) || 1));
  const has = { contains: q, mode: "insensitive" as const };
  const where: Prisma.StoreWhereInput = {
    ...(q ? { OR: [{ name: has }, { subdomain: has }, { owner: { OR: [{ email: has }, { name: has }, { phone: has }] } }, { domains: { some: { hostname: has } } }] } : {}),
    ...(status ? { status } : {}), ...(state || sp.plan ? { subscription: { ...(state ? { status: state } : {}), ...(sp.plan ? { plan: { key: sp.plan } } : {}) } } : {}),
  };
  const [total, stores, plans] = await Promise.all([
    prisma.store.count({ where }),
    prisma.store.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * PER_PAGE, take: PER_PAGE, include: { owner: { select: { email: true } }, subscription: { include: { plan: { select: { name: true } } } }, _count: { select: { products: true, orders: true } } } }),
    prisma.plan.findMany({ orderBy: { priceInPaise: "asc" }, select: { key: true, name: true } }),
  ]);
  const link = (to: number) => `/admin/stores?${new URLSearchParams(Object.entries({ ...sp, page: String(to) }).filter((e): e is [string, string] => Boolean(e[1])))}`;
  const pick = (name: string, label: string, options: [string, string][], value?: string) => (
    <label className="text-xs text-neutral-700">{label}<select name={name} defaultValue={value ?? ""} className={field}><option value="">All</option>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
  );
  return (
    <>
      <h1 className="text-3xl font-extrabold">Stores</h1>
      <form role="search" className="grid items-end gap-3 rounded-2xl border border-neutral-200 bg-white p-4 sm:grid-cols-[2fr_1fr_1fr_1fr_auto]">
        <label className="text-xs text-neutral-700">Store, email, phone or domain<input type="search" name="q" defaultValue={q} className={field} /></label>
        {pick("status", "Store", STATUSES.map((s) => [s, s.toLowerCase()]), status)}
        {pick("state", "Payment", PLAN_STATES.map((s) => [s, s.toLowerCase().replace("_", " ")]), state)}
        {pick("plan", "Plan", plans.map((p) => [p.key, p.name]), sp.plan)}
        <button type="submit" className="min-h-10 rounded-lg bg-neutral-900 px-5 text-sm font-semibold text-white">Search</button>
      </form>
      <p role="status" className="text-sm text-neutral-600">{total} store(s)</p>
      <Table label="Stores" head={["Store", "Owner", "Plan", "Store is", "Products, orders", "Since"]} empty="Nothing found." rows={stores.map((s) => [
        <span key="n"><Link href={`/admin/stores/${s.id}`} prefetch={false} className="font-semibold underline">{s.name}</Link><span className="block text-xs text-neutral-600">{storefrontHostLabel(s.subdomain)}</span></span>,
        s.owner.email, s.subscription ? `${s.subscription.plan.name}, ${s.subscription.status.toLowerCase().replace("_", " ")}` : "none", s.status.toLowerCase(), `${s._count.products}, ${s._count.orders}`, dayOf(s.createdAt),
      ])} />
      <nav aria-label="Pages" className="flex gap-4 text-sm">{page > 1 && <Link href={link(page - 1)} className="underline">Newer</Link>}{page * PER_PAGE < total && <Link href={link(page + 1)} className="underline">Older</Link>}</nav>
    </>
  );
}
