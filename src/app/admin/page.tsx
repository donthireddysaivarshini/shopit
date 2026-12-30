import { prisma } from "@/lib/db";
import { storefrontHostLabel } from "@/lib/storefront-url";
import { requireAdmin } from "@/lib/admin-auth";
import {
  adminLogoutAction,
  createPlatformAnnouncementAction,
  extendStoreTrialAction,
  toggleStoreSuspensionAction,
} from "@/lib/actions/admin-actions";
import { formatPaise } from "@/lib/money";
import { StatusBadge } from "@/components/dashboard/status-badge";

export default async function SuperAdminPage() {
  const admin = await requireAdmin();

  const [storeCount, orderCount, gmvAgg, stores, failedWebhooks, announcements] = await Promise.all([
    prisma.store.count(),
    prisma.order.count(),
    prisma.order.aggregate({
      where: { status: { in: ["PAID", "CONFIRMED", "READY_TO_SHIP", "SHIPPED", "DELIVERED", "RETURN_REQUESTED"] } },
      _sum: { totalInPaise: true },
    }),
    prisma.store.findMany({
      orderBy: { createdAt: "desc" },
      take: 50,
      include: {
        owner: { select: { email: true } },
        subscription: { include: { plan: { select: { name: true } } } },
        _count: { select: { products: true, orders: true } },
      },
    }),
    prisma.webhookEventLog.findMany({
      where: { status: "FAILED" },
      orderBy: { receivedAt: "desc" },
      take: 20,
    }),
    prisma.platformAnnouncement.findMany({ orderBy: { createdAt: "desc" }, take: 10 }),
  ]);

  return (
    <div className="min-h-screen bg-neutral-50 px-6 py-8">
      <div className="mx-auto max-w-6xl space-y-8">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-brand-700">Shopit Super-Admin</p>
            <h1 className="text-3xl font-extrabold text-neutral-900">Platform Operations</h1>
            <p className="text-xs text-neutral-500">Signed in as {admin.email} ({admin.role})</p>
          </div>
          <form action={adminLogoutAction}>
            <button
              type="submit"
              className="rounded-xl border border-neutral-300 bg-white px-4 py-2 text-xs font-semibold text-neutral-700 hover:bg-neutral-100"
            >
              Sign out
            </button>
          </form>
        </header>

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-lift">
            <p className="text-xs font-semibold uppercase text-neutral-500">Total Stores</p>
            <p className="mt-1 text-2xl font-extrabold">{storeCount}</p>
          </div>
          <div className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-lift">
            <p className="text-xs font-semibold uppercase text-neutral-500">Platform Orders</p>
            <p className="mt-1 text-2xl font-extrabold">{orderCount}</p>
          </div>
          <div className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-lift">
            <p className="text-xs font-semibold uppercase text-neutral-500">Platform GMV</p>
            <p className="mt-1 text-2xl font-extrabold">{formatPaise(gmvAgg._sum.totalInPaise ?? 0)}</p>
          </div>
        </div>

        <section className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-lift">
          <h2 className="mb-4 text-lg font-bold text-neutral-900">Merchants</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-neutral-200 text-xs uppercase text-neutral-500">
                <tr>
                  <th className="py-2 pr-4">Store</th>
                  <th className="py-2 pr-4">Owner</th>
                  <th className="py-2 pr-4">Plan</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2 pr-4">Catalog / Orders</th>
                  <th className="py-2">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {stores.map((s) => (
                  <tr key={s.id}>
                    <td className="py-3 pr-4 font-semibold">
                      {s.name}
                      <span className="block font-mono text-xs text-neutral-400">{storefrontHostLabel(s.subdomain)}</span>
                    </td>
                    <td className="py-3 pr-4 text-xs text-neutral-600">{s.owner.email}</td>
                    <td className="py-3 pr-4 text-xs">
                      {s.subscription?.plan.name ?? "None"} ({s.subscription?.status ?? "-"})
                    </td>
                    <td className="py-3 pr-4">
                      <StatusBadge status={s.status} />
                    </td>
                    <td className="py-3 pr-4 text-xs">
                      {s._count.products} products · {s._count.orders} orders
                    </td>
                    <td className="py-3">
                      <div className="flex gap-2 text-xs font-semibold">
                        <form action={toggleStoreSuspensionAction.bind(null, s.id, s.status !== "SUSPENDED")}>
                          <button type="submit" className="text-neutral-900 hover:underline">
                            {s.status === "SUSPENDED" ? "Reactivate" : "Suspend"}
                          </button>
                        </form>
                        <form action={extendStoreTrialAction.bind(null, s.id, 14)}>
                          <button type="submit" className="text-brand-700 hover:underline">
                            +14d trial
                          </button>
                        </form>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <div className="grid gap-6 md:grid-cols-2">
          <section className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-lift">
            <h2 className="mb-3 text-lg font-bold text-neutral-900">Platform Announcements</h2>
            <form action={createPlatformAnnouncementAction} className="mb-4 space-y-2">
              <input
                name="title"
                placeholder="Announcement title"
                required
                className="w-full rounded-xl border border-neutral-300 px-3 py-2 text-sm"
              />
              <input
                name="body"
                placeholder="Message to merchants"
                required
                className="w-full rounded-xl border border-neutral-300 px-3 py-2 text-sm"
              />
              <button type="submit" className="rounded-xl bg-brand-600 px-4 py-2 text-xs font-semibold text-white">
                Publish announcement
              </button>
            </form>
            <ul className="space-y-2 text-xs">
              {announcements.map((a) => (
                <li key={a.id} className="rounded-lg bg-neutral-50 p-2.5">
                  <p className="font-semibold">{a.title}</p>
                  <p className="text-neutral-600">{a.body}</p>
                </li>
              ))}
            </ul>
          </section>

          <section className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-lift">
            <h2 className="mb-3 text-lg font-bold text-neutral-900">Failed Webhooks ({failedWebhooks.length})</h2>
            {failedWebhooks.length === 0 ? (
              <p className="text-xs text-neutral-500">Zero failed webhooks.</p>
            ) : (
              <ul className="space-y-2 text-xs">
                {failedWebhooks.map((w) => (
                  <li key={w.id} className="rounded-lg bg-neutral-50 p-2.5 text-neutral-900">
                    <span className="font-semibold">{w.provider}</span> ({w.eventType}) — {w.errorMessage}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
