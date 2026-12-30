import Link from "next/link";
import { Card, Facts, Table } from "@/components/admin/parts";
import { requireAdmin } from "@/lib/admin-auth";
import { monthlyRevenue } from "@/lib/billing/subscriptions";
import { prisma } from "@/lib/db";
import { DEMO_SUBDOMAINS } from "@/lib/demo-stores";
import { formatPaise } from "@/lib/money";

const REAL = { subdomain: { notIn: DEMO_SUBDOMAINS } };
const STATUS: Record<string, string> = { TRIALING: "On trial", ACTIVE: "Paid", PAST_DUE: "Payment late", EXPIRED: "Paused", CANCELLED: "Cancelled", PENDING: "No plan yet" };
const monthAgo = () => new Date(Date.now() - 30 * 86_400_000);

export default async function AdminOverviewPage() {
  await requireAdmin();
  const since = monthAgo();
  const [stores, live, created, states, revenue, sold, top, failedWebhooks, brokenDomains] = await Promise.all([
    prisma.store.count({ where: REAL }),
    prisma.store.count({ where: { ...REAL, status: "ACTIVE" } }),
    prisma.store.count({ where: { ...REAL, createdAt: { gte: since } } }),
    prisma.subscription.groupBy({ by: ["status"], where: { store: REAL }, _count: true }),
    monthlyRevenue(),
    prisma.order.aggregate({ where: { store: REAL, paymentStatus: { in: ["PAID", "PARTIALLY_REFUNDED", "COD_COLLECTED"] }, placedAt: { gte: since } }, _sum: { totalInPaise: true }, _count: true }),
    prisma.order.groupBy({ by: ["storeId"], where: { store: REAL, paymentStatus: { in: ["PAID", "PARTIALLY_REFUNDED", "COD_COLLECTED"] }, placedAt: { gte: since } }, _sum: { totalInPaise: true }, _count: true, orderBy: { _sum: { totalInPaise: "desc" } }, take: 10 }),
    prisma.webhookEventLog.count({ where: { status: "FAILED" } }),
    prisma.domain.count({ where: { type: "CUSTOM", OR: [{ status: "FAILED" }, { sslStatus: "ERROR" }] } }),
  ]);
  const names = new Map((await prisma.store.findMany({ where: { id: { in: top.map((t) => t.storeId) } }, select: { id: true, name: true } })).map((s) => [s.id, s.name]));
  return (
    <>
      <h1 className="text-3xl font-extrabold">Overview</h1>
      {(failedWebhooks > 0 || brokenDomains > 0) && <p role="status" className="rounded-xl border border-neutral-900 bg-white p-4 text-sm">{failedWebhooks} message(s) of providers failed, {brokenDomains} domain(s) do not work. <Link href="/admin/system" className="underline">Look at the system</Link></p>}
      <Card title="Money">
        <Facts facts={[["Income a month from plans", formatPaise(revenue.inPaise)], ["Income a year at this rate", formatPaise(revenue.inPaise * 12)], ["Stores that pay", revenue.paying]]} />
      </Card>
      <Card title="Stores">
        <Facts facts={[["All stores", stores], ["Open to shoppers", live], ["New in the last 30 days", created], ...states.map((s): [string, number] => [STATUS[s.status] ?? s.status, s._count])]} />
      </Card>
      <Card title="Sales of all merchants, last 30 days">
        <Facts facts={[["Paid orders", sold._count], ["Paid by shoppers", formatPaise(sold._sum.totalInPaise ?? 0)]]} />
        <Table label="Stores with the most sales" head={["Store", "Orders", "Sales"]} empty="No paid orders yet." rows={top.map((t) => [<Link key="s" href={`/admin/stores/${t.storeId}`} className="underline">{names.get(t.storeId)}</Link>, t._count, formatPaise(t._sum.totalInPaise ?? 0)])} />
      </Card>
    </>
  );
}
