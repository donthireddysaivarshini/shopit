import Link from "next/link";
import { AdminButton, AdminForm } from "@/components/admin/admin-form";
import { Card, Facts, field, Table, when } from "@/components/admin/parts";
import { createPlatformAnnouncementAction, retryJobAction, retryWebhookEventAction, setPlatformAnnouncementActiveAction, setTemplateEnabledAction } from "@/lib/actions/admin-actions";
import { adminMay, requireAdmin } from "@/lib/admin-auth";
import { prisma } from "@/lib/db";
import { inTemplateOrder } from "@/lib/demo-stores";
import { getQueue, isWorkerAlive, SHOPIT_QUEUES } from "@/lib/queues";

/** Names and errors only: job data can hold ids of customers. Redis may be away; the page still opens. */
async function loadFailedJobs() {
  const jobs = await Promise.all(Object.values(SHOPIT_QUEUES).map(async (queue) => ((await getQueue(queue)?.getFailed(0, 19).catch(() => [])) ?? []).filter(Boolean).map((j) => ({ queue, id: String(j.id), name: j.name, error: (j.failedReason ?? "").slice(0, 200), at: j.finishedOn ? new Date(j.finishedOn) : null }))));
  return jobs.flat();
}

export default async function AdminSystemPage() {
  const admin = await requireAdmin();
  const [worker, jobs, webhooks, waiting, domains, templates, news] = await Promise.all([
    isWorkerAlive(), loadFailedJobs(),
    prisma.webhookEventLog.findMany({ where: { status: "FAILED" }, orderBy: { receivedAt: "desc" }, take: 50, select: { id: true, provider: true, eventType: true, errorMessage: true, receivedAt: true, storeId: true } }),
    prisma.webhookEventLog.count({ where: { status: "RECEIVED" } }),
    prisma.domain.findMany({ where: { type: "CUSTOM" }, orderBy: [{ brokenSince: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }], take: 100, include: { store: { select: { name: true } } } }),
    prisma.template.findMany({ orderBy: { createdAt: "asc" }, include: { _count: { select: { stores: true } } } }),
    prisma.platformAnnouncement.findMany({ orderBy: { createdAt: "desc" }, take: 20 }),
  ]);
  const [mayStores, mayPlatform] = [adminMay(admin.role, "STORES"), adminMay(admin.role, "PLATFORM")];
  return (
    <>
      <h1 className="text-3xl font-extrabold">System</h1>
      <Card title="Work in the background">
        <Facts facts={[["Worker", worker ? "running" : "no sign of life"], ["Messages waiting", waiting], ["Failed jobs", jobs.length]]} />
        <Table label="Failed jobs" head={["When", "Job", "Error", ""]} empty="No failed jobs." rows={jobs.map((j) => [when(j.at), j.name, j.error, mayStores && <AdminButton key="r" action={retryJobAction.bind(null, j.queue, j.id)} label="Try again" name={j.name} />])} />
      </Card>
      <Card title="Messages of payment providers that failed">
        <Table label="Failed messages" head={["When", "Provider", "Event", "Why", ""]} empty="None failed." rows={webhooks.map((w) => [when(w.receivedAt), w.provider, w.eventType, w.errorMessage, <span key="a" className="flex flex-wrap gap-3">{mayStores && <AdminButton action={retryWebhookEventAction.bind(null, w.id)} label="Try again" name={w.eventType} />}{w.storeId !== "PLATFORM" && <Link href={`/admin/stores/${w.storeId}`} className="underline">Store</Link>}</span>])} />
      </Card>
      <Card title="Domains of merchants">
        <Table label="Domains" head={["Domain", "Store", "DNS", "Certificate", "Broken since", "Last checked"]} empty="No own domains yet." rows={domains.map((d) => [d.hostname, <Link key="s" href={`/admin/stores/${d.storeId}`} className="underline">{d.store.name}</Link>, d.status.toLowerCase(), `${d.sslStatus.toLowerCase()}${d.tlsExpiresAt ? `, until ${when(d.tlsExpiresAt)}` : ""}`, when(d.brokenSince), when(d.lastCheckedAt)])} />
      </Card>
      <Card title="Templates">
        <Table label="Templates" head={["Template", "Stores", "New stores can choose it", ""]} empty="" rows={inTemplateOrder(templates).map((t) => [t.name, t._count.stores, t.isEnabled ? "yes" : "no", mayPlatform && <AdminButton key="t" action={setTemplateEnabledAction.bind(null, t.key, !t.isEnabled)} label={t.isEnabled ? "Take away" : "Offer"} name={t.name} />])} />
      </Card>
      <Card title="News for all merchants">
        {mayPlatform && (
          <AdminForm action={createPlatformAnnouncementAction} label="Show to all merchants" confirm="Every merchant sees this in the dashboard. Show it?">
            <label className="block text-xs text-neutral-700">Title<input name="title" maxLength={120} required className={field} /></label>
            <label className="block text-xs text-neutral-700">Message<textarea name="body" rows={3} maxLength={2000} required className={field} /></label>
          </AdminForm>
        )}
        <Table label="News" head={["When", "Title", "Shown", ""]} empty="No news yet." rows={news.map((n) => [when(n.createdAt), n.title, n.isActive ? "yes" : "no", mayPlatform && <AdminButton key="n" action={setPlatformAnnouncementActiveAction.bind(null, n.id, !n.isActive)} label={n.isActive ? "Hide" : "Show again"} name={n.title} />])} />
      </Card>
    </>
  );
}
