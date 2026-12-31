import { checkPagePermission } from "@/lib/dal";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { prisma } from "@/lib/db";
import { getCategoryChoices, getChoiceGroupNames, getOptionPresets, getPhotoLibrary } from "@/lib/catalog/form-data";
import { ProductForm } from "@/components/dashboard/product-form";

export default async function NewProductPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const ctx = await checkPagePermission(storeId, "CATALOG_WRITE");
  if (!ctx.allowed) {
    return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="create products" />;
  }

  const [customFieldDefinitions, categories, collections, sizeCharts, library, presets, choiceGroups] = await Promise.all([
    prisma.customFieldDefinition.findMany({ where: { storeId, scope: "PRODUCT" }, orderBy: { sortOrder: "asc" } }),
    getCategoryChoices(storeId),
    prisma.collection.findMany({ where: { storeId }, orderBy: { name: "asc" } }),
    prisma.sizeChart.findMany({ where: { storeId }, orderBy: { name: "asc" } }),
    getPhotoLibrary(storeId),
    getOptionPresets(storeId),
    getChoiceGroupNames(storeId),
  ]);

  return (
    <div className="max-w-4xl">
      <h1 className="mb-6 text-3xl font-extrabold text-neutral-900">{ctx.store.template.key === "food" ? "Add a dish" : "Add a product"}</h1>
      <div>
        <ProductForm
          storeId={storeId}
          customFieldDefinitions={customFieldDefinitions}
          categories={categories}
          collections={collections}
          sizeCharts={sizeCharts}
          library={library}
          presets={presets}
          template={ctx.store.template.key}
          choiceGroups={choiceGroups}
        />
      </div>
    </div>
  );
}
