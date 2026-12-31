import { AccessDenied } from "@/components/dashboard/access-denied";
import { KitchenBoard } from "@/components/dashboard/food/kitchen-board";
import { checkPagePermission } from "@/lib/dal";
import { openState } from "@/lib/ordering/hours";
import { loadKitchen } from "@/lib/ordering/kitchen";
import { hasStorePermission } from "@/lib/rbac";
import { readOrderingSettings } from "@/lib/store-settings";

export const metadata = { title: "Kitchen" };

export default async function KitchenPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const ctx = await checkPagePermission(storeId, "ORDERS_READ");
  if (!ctx.allowed) return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="see the kitchen" />;
  const ordering = readOrderingSettings(ctx.store.settings);
  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-bold tracking-tight">Kitchen</h1>
      <KitchenBoard storeId={storeId} tickets={await loadKitchen(storeId)} paused={ordering.paused} state={openState({ ...ordering, paused: false }).text} canWrite={hasStorePermission(ctx.role, "ORDERS_FULFILL")} />
    </div>
  );
}
