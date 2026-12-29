import Link from "next/link";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { DeleteCollectionButton } from "@/components/dashboard/delete-collection-button";
import { OptionPresets, SizeChartsManager } from "@/components/dashboard/size-charts-manager";
import { Button } from "@/components/ui/button";
import { getOptionPresets, getPhotoLibrary } from "@/lib/catalog/form-data";
import { checkPagePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { hasStorePermission } from "@/lib/rbac";

export default async function CollectionsPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const ctx = await checkPagePermission(storeId, "CATALOG_READ");
  if (!ctx.allowed) {
    return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="view collections" />;
  }
  const canWrite = hasStorePermission(ctx.role, "CATALOG_WRITE");

  const live = { deletedAt: null };
  const [collections, sizeCharts, presets, menuItems] = await Promise.all([
    prisma.collection.findMany({
      where: { storeId },
      include: { _count: { select: { products: { where: { product: live } } } } },
      orderBy: [{ isSystem: "desc" }, { createdAt: "desc" }],
    }),
    prisma.sizeChart.findMany({ where: { storeId }, include: { _count: { select: { products: { where: live } } } }, orderBy: { createdAt: "desc" } }),
    getOptionPresets(storeId),
    prisma.menuItem.findMany({ where: { storeId }, select: { label: true, linkKind: true, linkRefId: true } }),
  ]);
  const library = await getPhotoLibrary(storeId, sizeCharts.map((c) => c.imageMediaId));

  return (
    <div className="max-w-3xl space-y-10">
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-extrabold text-neutral-900">Collections</h1>
          {canWrite && (
            <Link href={`/dashboard/stores/${storeId}/collections/new`}>
              <Button>+ New collection</Button>
            </Link>
          )}
        </div>
        <p className="text-sm text-neutral-500">Groups of products for your home page and menus. You choose the products, or rules add them for you.</p>
        <ul className="space-y-2">
          {collections.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-neutral-200 bg-white px-4 py-3 text-sm">
              <span className="flex-1">
                <span className="font-semibold text-neutral-900">{c.name}</span>{" "}
                <span className="text-neutral-500">
                  ({c.type === "SMART" ? "automatic" : "chosen by you"}, {c._count.products} products{c.isActive ? "" : ", hidden"})
                </span>
              </span>
              {canWrite && (
                <Link href={`/dashboard/stores/${storeId}/collections/${c.id}`} aria-label={`Edit ${c.name}`} className="text-xs underline">
                  Edit
                </Link>
              )}
              {canWrite && !c.isSystem && (
                <DeleteCollectionButton
                  storeId={storeId}
                  collectionId={c.id}
                  name={c.name}
                  usedIn={menuItems.filter((m) => m.linkKind === "COLLECTION" && m.linkRefId === c.id).map((m) => `menu "${m.label}"`)}
                />
              )}
            </li>
          ))}
        </ul>
      </section>
      <SizeChartsManager
        storeId={storeId}
        canWrite={canWrite}
        library={library}
        charts={sizeCharts.map((c) => ({
          id: c.id,
          name: c.name,
          headers: Array.isArray(c.headers) ? (c.headers as string[]) : [],
          rows: Array.isArray(c.rows) ? (c.rows as string[][]) : [],
          imageMediaId: c.imageMediaId,
          notes: c.notes,
          products: c._count.products,
        }))}
      />
      {presets.length > 0 && <OptionPresets storeId={storeId} canWrite={canWrite} presets={presets} />}
    </div>
  );
}
