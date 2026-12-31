import { AccessDenied } from "@/components/dashboard/access-denied";
import { ChoiceGroups } from "@/components/dashboard/food/choice-groups";
import { MenuTabs } from "@/components/dashboard/food/menu-tabs";
import { checkPagePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { hasStorePermission } from "@/lib/rbac";

export const metadata = { title: "Choices and extras" };

export default async function ChoicesPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const ctx = await checkPagePermission(storeId, "CATALOG_READ");
  if (!ctx.allowed) return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="see the menu" />;
  const [groups, dishes] = await Promise.all([
    prisma.modifierGroup.findMany({ where: { storeId }, orderBy: { sortOrder: "asc" }, include: { options: { orderBy: { sortOrder: "asc" } }, products: { where: { product: { deletedAt: null } }, select: { productId: true } } } }),
    prisma.product.findMany({ where: { storeId, deletedAt: null, status: { not: "ARCHIVED" } }, orderBy: { name: "asc" }, take: 500, select: { id: true, name: true } }),
  ]);
  return (
    <div className="max-w-4xl space-y-6">
      <h1 className="text-3xl font-bold tracking-tight">Menu</h1>
      <MenuTabs storeId={storeId} />
      <p className="max-w-2xl text-sm text-neutral-700">Crust, toppings, milk or sugar: write each choice once and use it in as many dishes as you like. For sizes with their own price, use “Sizes” in the dish.</p>
      <ChoiceGroups storeId={storeId} dishes={dishes} canWrite={hasStorePermission(ctx.role, "CATALOG_WRITE")} groups={groups.map((g) => ({ id: g.id, name: g.name, min: g.minChoices, max: g.maxChoices, productIds: g.products.map((p) => p.productId), options: g.options }))} />
    </div>
  );
}
