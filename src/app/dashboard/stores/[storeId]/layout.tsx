import { checkPagePermission, getUserStoreMemberships } from "@/lib/dal";
import { StoreNav } from "@/components/dashboard/store-nav";
import { CommandPalette } from "@/components/dashboard/command-palette";
import { prisma } from "@/lib/db";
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
  const ctx = await checkPagePermission(storeId, "DASHBOARD_VIEW");
  const [memberships, news] = await Promise.all([
    ctx.role === "SUPPORT" ? [] : getUserStoreMemberships().then((m) => m.memberships),
    prisma.platformAnnouncement.findMany({ where: { isActive: true }, orderBy: { createdAt: "desc" }, take: 3 }),
  ]);

  const storeOptions = memberships.map((m) => ({
    storeId: m.storeId,
    storeName: m.store.name,
    role: m.role as StoreRoleType,
  }));

  return (
    <div data-store-pages="" className="flex flex-col pb-20 md:flex-row md:gap-8 md:pb-0">
      <StoreNav
        storeId={ctx.store.id}
        storeName={ctx.store.name}
        storeStatus={ctx.store.status}
        role={ctx.role}
        storeOptions={storeOptions}
        food={ctx.store.template.key === "food"}
        attention={await loadAttention(ctx.store.id, ctx.role)}
      />
      <CommandPalette storeId={ctx.store.id} role={ctx.role} />
      <div className="mx-auto w-full min-w-0 flex-1 py-6 sm:py-8 md:max-w-7xl">
        {news.map((n) => (
          <aside key={n.id} aria-label="News from Shopit" className="mb-4 rounded-xl border border-neutral-300 bg-white p-4 text-sm">
            <p className="font-semibold">{n.title}</p>
            <p className="mt-1 whitespace-pre-line text-neutral-700">{n.body}</p>
          </aside>
        ))}
        {ctx.store.status === "SUSPENDED" && !ctx.store.deletionRequestedAt && <p role="alert" className="mb-4 rounded-xl border border-neutral-900 bg-white p-4 text-sm">This store is suspended by Shopit. Shoppers cannot open it and nothing can be changed. Please contact support.</p>}
        {children}
      </div>
    </div>
  );
}
