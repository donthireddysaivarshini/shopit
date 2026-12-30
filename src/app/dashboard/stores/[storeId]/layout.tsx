import { checkPagePermission, getUserStoreMemberships } from "@/lib/dal";
import { StoreNav } from "@/components/dashboard/store-nav";
import { CommandPalette } from "@/components/dashboard/command-palette";
import { loadAttention } from "@/lib/attention";
import type { StoreRoleType } from "@/lib/rbac";

export default async function StoreDashboardLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ storeId: string }>;
}) {
  const { storeId } = await params;
  const [ctx, { memberships }] = await Promise.all([
    checkPagePermission(storeId, "DASHBOARD_VIEW"),
    getUserStoreMemberships(),
  ]);

  const storeOptions = memberships.map((m) => ({
    storeId: m.storeId,
    storeName: m.store.name,
    role: m.role as StoreRoleType,
  }));

  return (
    <div className="flex flex-col gap-6 pb-20 md:flex-row md:gap-8 md:pb-0">
      <StoreNav
        storeId={ctx.store.id}
        storeName={ctx.store.name}
        storeStatus={ctx.store.status}
        role={ctx.role}
        storeOptions={storeOptions}
        attention={await loadAttention(ctx.store.id, ctx.role)}
      />
      <CommandPalette storeId={ctx.store.id} role={ctx.role} />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
