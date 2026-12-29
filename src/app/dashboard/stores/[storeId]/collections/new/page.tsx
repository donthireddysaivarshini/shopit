import { AccessDenied } from "@/components/dashboard/access-denied";
import { CollectionForm } from "@/components/dashboard/collection-form";
import { getCategoryChoices, getPhotoLibrary } from "@/lib/catalog/form-data";
import { checkPagePermission } from "@/lib/dal";

export default async function NewCollectionPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const ctx = await checkPagePermission(storeId, "CATALOG_WRITE");
  if (!ctx.allowed) return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="create collections" />;
  const [categories, library] = await Promise.all([getCategoryChoices(storeId), getPhotoLibrary(storeId)]);
  return (
    <div className="max-w-2xl space-y-6">
      <h1 className="text-2xl font-extrabold text-neutral-900">New collection</h1>
      <CollectionForm storeId={storeId} categories={categories} library={library} />
    </div>
  );
}
