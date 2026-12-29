import { AccessDenied } from "@/components/dashboard/access-denied";
import { CategoriesManager } from "@/components/dashboard/categories-manager";
import { getPhotoLibrary } from "@/lib/catalog/form-data";
import { checkPagePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { hasStorePermission } from "@/lib/rbac";

export default async function CategoriesPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const ctx = await checkPagePermission(storeId, "CATALOG_READ");
  if (!ctx.allowed) {
    return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="view categories" />;
  }

  const categories = await prisma.category.findMany({
    where: { storeId },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    include: { _count: { select: { products: { where: { deletedAt: null } } } } },
  });
  const library = await getPhotoLibrary(storeId, categories.map((c) => c.imageMediaId));

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-neutral-900">Categories</h1>
        <p className="mt-1 text-sm text-neutral-500">Group products so shoppers find them. A category can have categories below it.</p>
      </div>
      <CategoriesManager
        storeId={storeId}
        canWrite={hasStorePermission(ctx.role, "CATALOG_WRITE")}
        library={library}
        categories={categories.map(({ id, name, slug, parentId, description, imageMediaId, isVisible, seoTitle, seoDescription, _count }) => ({
          id, name, slug, parentId, description, imageMediaId, isVisible, seoTitle, seoDescription, products: _count.products,
        }))}
      />
    </div>
  );
}
