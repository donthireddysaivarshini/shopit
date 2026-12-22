import { checkPagePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { TableBody, TableContainer, TableHead } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/empty-state";
import { Select } from "@/components/ui/select";
import { Button } from "@/components/ui/button";

const RETENTION_DAYS = 180;

export default async function ActivityLogPage({
  params,
  searchParams,
}: {
  params: Promise<{ storeId: string }>;
  searchParams: Promise<{ actor?: string }>;
}) {
  const { storeId } = await params;
  const sp = await searchParams;

  const ctx = await checkPagePermission(storeId, "ACTIVITY_VIEW");
  if (!ctx.allowed) {
    return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="view activity logs" />;
  }

  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - RETENTION_DAYS);
  const actorFilter = sp.actor?.trim() || undefined;

  const [members, logs] = await Promise.all([
    prisma.storeMember.findMany({
      where: { storeId },
      include: { user: { select: { id: true, name: true, email: true } } },
    }),
    prisma.activityLog.findMany({
      where: {
        storeId,
        createdAt: { gte: cutoff },
        ...(actorFilter ? { actorUserId: actorFilter } : {}),
      },
      include: { actor: { select: { name: true, email: true } } },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
  ]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold text-neutral-900">Activity log</h1>
          <p className="mt-1 text-sm text-neutral-500">Audit trail retained for {RETENTION_DAYS} days.</p>
        </div>

        <form method="get" className="flex items-center gap-2">
          <Select name="actor" defaultValue={actorFilter ?? ""} className="w-56 py-2">
            <option value="">All team members</option>
            {members.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.user.name || m.user.email}
              </option>
            ))}
          </Select>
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
                  {log.createdAt.toLocaleString("en-IN")}
                </td>
                <td className="px-4 py-3 text-neutral-900">
                  {log.actor ? log.actor.name || log.actor.email : "System"}
                </td>
                <td className="px-4 py-3 font-mono text-xs font-semibold text-neutral-800">{log.action}</td>
                <td className="px-4 py-3 text-xs text-neutral-600">
                  {log.entityType}
                  {log.entityId ? ` (${log.entityId.slice(0, 10)}…)` : ""}
                </td>
              </tr>
            ))}
          </TableBody>
        </TableContainer>
      )}
    </div>
  );
}

