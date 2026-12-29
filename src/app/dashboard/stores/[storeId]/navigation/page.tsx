import { AccessDenied } from "@/components/dashboard/access-denied";
import { MenusManager } from "@/components/dashboard/menus-manager";
import { checkPagePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { getLinkChoices } from "@/lib/link-choices";
import { createSystemMenusTx, loadMenusForEditing } from "@/lib/navigation";

export default async function NavigationPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const ctx = await checkPagePermission(storeId, "THEME_WRITE");
  if (!ctx.allowed) return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="change menus" />;
  await prisma.$transaction((tx) => createSystemMenusTx(tx, storeId));
  const [menus, choices] = await Promise.all([loadMenusForEditing(storeId), getLinkChoices(storeId)]);
  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-neutral-900">Navigation</h1>
        <p className="mt-1 text-sm text-neutral-500">Menus have no draft: every change is live in your store at once. Links follow their target when its address changes.</p>
      </div>
      <MenusManager storeId={storeId} menus={menus} choices={choices} />
    </div>
  );
}
