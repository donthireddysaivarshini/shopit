import Link from "next/link";
import { notFound } from "next/navigation";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { CollectionForm, CollectionProducts } from "@/components/dashboard/collection-form";
import { collectionRulesSchema } from "@/lib/catalog/collection-rules";
import { getCategoryChoices, getPhotoLibrary } from "@/lib/catalog/form-data";
import { checkPagePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";

export default async function EditCollectionPage({ params }: { params: Promise<{ storeId: string; collectionId: string }> }) {
  const { storeId, collectionId } = await params;
  const ctx = await checkPagePermission(storeId, "CATALOG_WRITE");
  if (!ctx.allowed) return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="edit collections" />;

  const collection = await prisma.collection.findFirst({
    where: { id: collectionId, storeId },
    include: { products: { where: { product: { deletedAt: null } }, orderBy: { position: "asc" }, include: { product: { select: { name: true } } } } },
  });
  if (!collection) notFound();
  const [categories, library, products] = await Promise.all([
    getCategoryChoices(storeId),
    getPhotoLibrary(storeId, [collection.imageMediaId]),
    prisma.product.findMany({ where: { storeId, deletedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true, images: true, status: true } }),
  ]);
  const smart = collection.type === "SMART";
  const { id, name, slug, type, sortMode, description, imageMediaId, isActive, isSystem, seoTitle, seoDescription } = collection;

  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <Link href={`/dashboard/stores/${storeId}/collections`} className="text-xs underline">
          All collections
        </Link>
        <h1 className="mt-1 text-2xl font-extrabold text-neutral-900">{name}</h1>
      </div>
      <CollectionForm
        storeId={storeId}
        categories={categories}
        library={library}
        collection={{ id, name, slug, type, sortMode, description, imageMediaId, isActive, isSystem, seoTitle, seoDescription, rules: collectionRulesSchema.safeParse(collection.rules).data ?? null }}
      />
      {/* The key starts the list again after the type of the collection was changed. */}
      <CollectionProducts
        key={type}
        storeId={storeId}
        collectionId={id}
        smart={smart}
        ordered={smart || sortMode === "MANUAL"}
        chosen={collection.products.filter((p) => !smart || p.pinned).map((p) => p.productId)}
        products={products.map((p) => ({ id: p.id, name: p.name, image: p.images[0] ?? null, hidden: p.status !== "ACTIVE" }))}
      />
      {smart && (
        <section className="rounded-2xl border border-neutral-200 bg-white p-5 text-sm">
          <h2 className="font-bold text-neutral-900">In this collection now ({collection.products.length})</h2>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-neutral-700">
            {collection.products.slice(0, 50).map((p) => (
              <li key={p.productId}>{p.product.name}</li>
            ))}
          </ol>
          {collection.products.length > 50 && <p className="mt-2 text-neutral-500">and {collection.products.length - 50} more</p>}
        </section>
      )}
    </div>
  );
}
