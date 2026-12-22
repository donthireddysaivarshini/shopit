import { notFound } from "next/navigation";
import { checkPagePermission } from "@/lib/dal";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { prisma } from "@/lib/db";
import { ProductForm } from "@/components/dashboard/product-form";

export default async function EditProductPage({
  params,
}: {
  params: Promise<{ storeId: string; productId: string }>;
}) {
  const { storeId, productId } = await params;
  const ctx = await checkPagePermission(storeId, "CATALOG_WRITE");
  if (!ctx.allowed) {
    return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="edit products" />;
  }

  const [product, customFieldDefinitions, categories, collections, sizeCharts] = await Promise.all([
    prisma.product.findUnique({
      where: { id: productId, storeId },
      include: {
        variants: { orderBy: { sortOrder: "asc" } },
        options: { orderBy: { position: "asc" }, include: { values: { orderBy: { position: "asc" } } } },
        faqs: { orderBy: { sortOrder: "asc" } },
        collections: true,
      },
    }),
    prisma.customFieldDefinition.findMany({ where: { storeId, scope: "PRODUCT" }, orderBy: { sortOrder: "asc" } }),
    prisma.category.findMany({ where: { storeId }, orderBy: { name: "asc" } }),
    prisma.collection.findMany({ where: { storeId }, orderBy: { name: "asc" } }),
    prisma.sizeChart.findMany({ where: { storeId }, orderBy: { name: "asc" } }),
  ]);
  if (!product || product.deletedAt) notFound();

  return (
    <div className="max-w-2xl">
      <h1 className="mb-6 text-3xl font-extrabold text-neutral-900">Edit {product.name}</h1>
      <div className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-lift">
        <ProductForm
          storeId={storeId}
          product={product}
          customFieldDefinitions={customFieldDefinitions}
          categories={categories}
          collections={collections}
          sizeCharts={sizeCharts}
        />
      </div>
    </div>
  );
}
