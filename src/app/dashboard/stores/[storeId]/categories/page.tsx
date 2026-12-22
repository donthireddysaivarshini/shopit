import { checkPagePermission } from "@/lib/dal";
import { hasStorePermission } from "@/lib/rbac";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { prisma } from "@/lib/db";
import { CategoryForm } from "@/components/dashboard/category-form";
import { DeleteCategoryButton } from "@/components/dashboard/delete-category-button";

export default async function CategoriesPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const ctx = await checkPagePermission(storeId, "CATALOG_READ");
  if (!ctx.allowed) {
    return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="view categories" />;
  }
  const canWrite = hasStorePermission(ctx.role, "CATALOG_WRITE");

  const categories = await prisma.category.findMany({
    where: { storeId },
    orderBy: { createdAt: "asc" },
    include: { _count: { select: { products: true } } },
  });

  return (
    <div className="max-w-xl space-y-8">
      <div>
        <h1 className="text-3xl font-extrabold text-neutral-900">Categories</h1>
        <p className="mt-1 text-sm text-neutral-500">
          Organize products so shoppers can browse and filter by category on your storefront.
        </p>
      </div>

      {categories.length > 0 && (
        <ul className="space-y-2">
          {categories.map((category) => (
            <li
              key={category.id}
              className="flex items-center justify-between rounded-xl border border-neutral-200 bg-white px-4 py-3 text-sm"
            >
              <span>
                <span className="font-semibold text-neutral-900">{category.name}</span>{" "}
                <span className="text-neutral-400">({category._count.products} products)</span>
              </span>
              {canWrite && <DeleteCategoryButton storeId={storeId} categoryId={category.id} />}
            </li>
          ))}
        </ul>
      )}

      {canWrite && <CategoryForm storeId={storeId} />}
    </div>
  );
}
