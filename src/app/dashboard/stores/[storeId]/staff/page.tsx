import { checkPagePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { StaffManager } from "@/components/dashboard/staff-manager";
import type { StoreRoleType } from "@/lib/rbac";

export default async function StaffPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const ctx = await checkPagePermission(storeId, "STAFF_MANAGE");
  if (!ctx.allowed) {
    return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="manage staff" />;
  }

  const [members, invites] = await Promise.all([
    prisma.storeMember.findMany({
      where: { storeId, isActive: true },
      include: { user: { select: { id: true, name: true, email: true } } },
      orderBy: { createdAt: "asc" },
    }),
    prisma.storeInvite.findMany({
      where: { storeId, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  const messages = await prisma.notificationLog.findMany({
    where: { storeId, dedupeKey: { in: invites.map((inv) => `invite:${inv.id}`) } },
    select: { dedupeKey: true, status: true },
  });
  const deliveryOf = new Map(messages.map((m) => [m.dedupeKey, m.status]));

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-3xl font-extrabold text-neutral-900">Staff &amp; permissions</h1>
        <p className="mt-1 text-sm text-neutral-500">
          Invite team members with role-based access. Removing someone ends their access to this store at once.
        </p>
      </div>

      <StaffManager
        storeId={storeId}
        currentUserId={ctx.user.id}
        members={members.map((m) => ({
          id: m.id,
          userId: m.userId,
          role: m.role as StoreRoleType,
          user: m.user,
        }))}
        invites={invites.map((inv) => ({
          id: inv.id,
          email: inv.email,
          role: inv.role as StoreRoleType,
          expiresAt: inv.expiresAt.toISOString(),
          emailStatus: deliveryOf.get(`invite:${inv.id}`) ?? null,
        }))}
      />
    </div>
  );
}
