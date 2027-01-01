import { notFound } from "next/navigation";
import { checkPagePermission } from "@/lib/dal";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { prisma } from "@/lib/db";
import { getCategoryChoices, getChoiceGroupNames, getOptionPresets, getPhotoLibrary } from "@/lib/catalog/form-data";
import { PHOTO_OPTIONS, photoOptions } from "@/lib/catalog/photo-options";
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

  const [product, customFieldDefinitions, categories, collections, sizeCharts, library, presets, choiceGroups] = await Promise.all([
    prisma.product.findUnique({
      where: { id: productId, storeId },
      include: {
        // Variants that were taken off sale are listed too, so they can be put back with their history.
        variants: { orderBy: { sortOrder: "asc" } },
        media: { orderBy: { position: "asc" }, include: { media: true, shownFor: PHOTO_OPTIONS } },
        options: { orderBy: { position: "asc" }, include: { values: { orderBy: { position: "asc" } } } },
        faqs: { orderBy: { sortOrder: "asc" } },
        collections: true,
        modifierGroups: { orderBy: { sortOrder: "asc" }, select: { groupId: true } },
      },
    }),
    prisma.customFieldDefinition.findMany({ where: { storeId, scope: "PRODUCT" }, orderBy: { sortOrder: "asc" } }),
    getCategoryChoices(storeId),
    prisma.collection.findMany({ where: { storeId }, orderBy: { name: "asc" } }),
    prisma.sizeChart.findMany({ where: { storeId }, orderBy: { name: "asc" } }),
    getPhotoLibrary(storeId),
    getOptionPresets(storeId),
    getChoiceGroupNames(storeId),
  ]);
  if (!product || product.deletedAt) notFound();

  const photos = product.media.map((m) => ({
    mediaId: m.mediaId,
    url: m.media.url,
    alt: m.altOverride ?? m.media.alt,
    shownFor: photoOptions(m),
  }));

  const video = product.videoMediaId ? await prisma.mediaAsset.findFirst({ where: { id: product.videoMediaId, storeId, kind: "VIDEO" }, select: { id: true, url: true } }) : null;

  return (
    <div className="max-w-4xl">
      <h1 className="mb-6 text-3xl font-extrabold text-neutral-900">Edit {product.name}</h1>
      <div>
        <ProductForm
          storeId={storeId}
          key={product.updatedAt.toISOString()}
          product={{ ...product, photos, video: video && { mediaId: video.id, url: video.url } }}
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
