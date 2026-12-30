import Link from "next/link";
import { checkPagePermission } from "@/lib/dal";
import { dayRange } from "@/lib/orders/list";
import { prisma } from "@/lib/db";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { TableBody, TableContainer, TableHead } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/empty-state";
import { Select } from "@/components/ui/select";
import { Button } from "@/components/ui/button";

const RETENTION_DAYS = 180;
const PAGE_SIZE = 50;
/** Written by the Shopit team when they look at a store or suspend it. */
const reasonOf = (metadata: unknown): string | null => {
  const reason = (metadata as { reason?: unknown } | null)?.reason;
  return typeof reason === "string" ? reason : null;
};

export default async function ActivityLogPage({
  params,
  searchParams,
}: {
  params: Promise<{ storeId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { storeId } = await params;
  const sp = await searchParams;

  const ctx = await checkPagePermission(storeId, "ACTIVITY_VIEW");
  if (!ctx.allowed) {
    return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="view activity logs" />;
  }

  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - RETENTION_DAYS);
  const text = (key: string) => (typeof sp[key] === "string" ? (sp[key] as string).trim() : "");
  const day = (key: string) => (/^\d{4}-\d{2}-\d{2}$/.test(text(key)) && !Number.isNaN(Date.parse(text(key))) ? text(key) : "");
  const [actorFilter, type, from, to] = [text("actor"), text("type"), day("from"), day("to")];
  const where = {
    storeId, ...(actorFilter ? { actorUserId: actorFilter } : {}), ...(type ? { entityType: type } : {}),
    AND: [{ createdAt: { gte: cutoff } }, ...(from || to ? [{ createdAt: dayRange(from, to) }] : [])],
  };
  const [total, types] = await Promise.all([prisma.activityLog.count({ where }), prisma.activityLog.findMany({ where: { storeId, createdAt: { gte: cutoff } }, distinct: ["entityType"], orderBy: { entityType: "asc" }, select: { entityType: true } })]);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(pages, Math.max(1, Math.floor(Number(sp.page)) || 1));
  const link = (n: number) => `/dashboard/stores/${storeId}/activity?${new URLSearchParams(Object.entries({ actor: actorFilter, type, from, to, page: String(n) }).filter(([, v]) => v))}`;

  const [members, logs] = await Promise.all([
    prisma.storeMember.findMany({
      where: { storeId },
      include: { user: { select: { id: true, name: true, email: true } } },
    }),
    prisma.activityLog.findMany({
      where,
      include: { actor: { select: { name: true, email: true } } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
  ]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold text-neutral-900">Activity log</h1>
          <p className="mt-1 text-sm text-neutral-500">{total === 1 ? "1 entry" : `${total} entries`}. Entries are kept for {RETENTION_DAYS} days.</p>
        </div>

        <form method="get" className="flex flex-wrap items-end gap-2 text-sm">
          <Select name="actor" aria-label="Person" defaultValue={actorFilter} className="w-48 py-2">
            <option value="">All team members</option>
            {members.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.user.name || m.user.email}
              </option>
            ))}
          </Select>
          <Select name="type" aria-label="Kind of entry" defaultValue={type} className="w-44 py-2">
            <option value="">Everything</option>
            {types.map((t) => <option key={t.entityType} value={t.entityType}>{t.entityType.replace(/([a-z])([A-Z])/g, "$1 $2")}</option>)}
          </Select>
          <label>From<input type="date" name="from" defaultValue={from} className="ml-1 rounded-lg border border-neutral-300 px-2 py-1.5" /></label>
          <label>To<input type="date" name="to" defaultValue={to} className="ml-1 rounded-lg border border-neutral-300 px-2 py-1.5" /></label>
          <Button type="submit" variant="secondary">
            Filter
          </Button>
        </form>
      </div>

      {logs.length === 0 ? (
        <EmptyState
          title="No activity recorded yet"
          description="Product edits, order updates, discounts, and staff changes will appear here."
        />
      ) : (
        <TableContainer>
          <TableHead>
            <tr>
              <th className="px-4 py-3">When</th>
              <th className="px-4 py-3">Actor</th>
              <th className="px-4 py-3">Action</th>
              <th className="px-4 py-3">Entity</th>
            </tr>
          </TableHead>
          <TableBody>
            {logs.map((log) => (
              <tr key={log.id}>
                <td className="px-4 py-3 whitespace-nowrap text-xs text-neutral-500">
                  {log.createdAt.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" })}
                </td>
                <td className="px-4 py-3 text-neutral-900">
                  {log.actor ? log.actor.name || log.actor.email : /^SUPPORT_VIEW|_BY_SHOPIT$/.test(log.action) ? "Shopit support" : "System"}
                </td>
                <td className="px-4 py-3 font-mono text-xs font-semibold text-neutral-800">{log.action.charAt(0) + log.action.slice(1).toLowerCase().replace(/_/g, " ")}{reasonOf(log.metadata) && <span className="block font-sans font-normal">Reason: {reasonOf(log.metadata)}</span>}</td>
                <td className="px-4 py-3 text-xs text-neutral-600">
                  {log.entityType}
                  {log.entityId ? ` (${log.entityId.slice(0, 10)}…)` : ""}
                </td>
              </tr>
            ))}
          </TableBody>
        </TableContainer>
      )}
      {pages > 1 && (
        <nav aria-label="Pages" className="flex items-center gap-4 text-sm">
          {page > 1 && <Link href={link(page - 1)} className="underline">Newer</Link>}
          <span>Page {page} of {pages}</span>
          {page < pages && <Link href={link(page + 1)} className="underline">Older</Link>}
        </nav>
      )}
    </div>
  );
}

