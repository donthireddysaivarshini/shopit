import { AccessDenied } from "@/components/dashboard/access-denied";
import { MenuTabs } from "@/components/dashboard/food/menu-tabs";
import { OrderingForm } from "@/components/dashboard/food/ordering-form";
import { checkPagePermission } from "@/lib/dal";
import { readOrderingSettings } from "@/lib/store-settings";

export const metadata = { title: "Ordering" };

export default async function OrderingPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const ctx = await checkPagePermission(storeId, "SETTINGS_WRITE");
  if (!ctx.allowed) return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="change how orders are taken" />;
  return (
    <div className="max-w-4xl space-y-6">
      <h1 className="text-3xl font-bold tracking-tight">Menu</h1>
      <MenuTabs storeId={storeId} />
      <OrderingForm storeId={storeId} value={readOrderingSettings(ctx.store.settings)} />
    </div>
  );
}
