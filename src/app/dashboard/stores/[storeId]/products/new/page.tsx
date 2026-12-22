import { checkPagePermission } from "@/lib/dal";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { prisma } from "@/lib/db";
import { ProductForm } from "@/components/dashboard/product-form";

export default async function NewProductPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const ctx = await checkPagePermission(storeId, "CATALOG_WRITE");
  if (!ctx.allowed) {
    return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="create products" />;
  }

  const [customFieldDefinitions, categories, collections, sizeCharts] = await Promise.all([
    prisma.customFieldDefinition.findMany({ where: { storeId, scope: "PRODUCT" }, orderBy: { sortOrder: "asc" } }),
    prisma.category.findMany({ where: { storeId }, orderBy: { name: "asc" } }),
    prisma.collection.findMany({ where: { storeId }, orderBy: { name: "asc" } }),
    prisma.sizeChart.findMany({ where: { storeId }, orderBy: { name: "asc" } }),
  ]);

  return (
    <div className="max-w-2xl">
      <h1 className="mb-6 text-3xl font-extrabold text-neutral-900">Add a product</h1>
      <div className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-lift">
        <ProductForm
          storeId={storeId}
          customFieldDefinitions={customFieldDefinitions}
          categories={categories}
          collections={collections}
          sizeCharts={sizeCharts}
        />
      </div>
    </div>
  );
}
