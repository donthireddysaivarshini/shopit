import { checkPagePermission } from "@/lib/dal";
import { hasStorePermission } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { CollectionsManager } from "@/components/dashboard/collections-manager";

export default async function CollectionsPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const ctx = await checkPagePermission(storeId, "CATALOG_READ");
  if (!ctx.allowed) {
    return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="view collections" />;
  }

  const [collections, sizeCharts] = await Promise.all([
    prisma.collection.findMany({
      where: { storeId },
      include: { _count: { select: { products: true } } },
      orderBy: { createdAt: "desc" },
    }),
    prisma.sizeChart.findMany({ where: { storeId }, orderBy: { createdAt: "desc" } }),
  ]);

  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <h1 className="text-3xl font-extrabold text-neutral-900">Collections &amp; Size Guides</h1>
        <p className="mt-1 text-sm text-neutral-500">
          Curate manual collections, rule-based smart collections, and reusable product size charts.
        </p>
      </div>

      <CollectionsManager
        storeId={storeId}
        canWrite={hasStorePermission(ctx.role, "CATALOG_WRITE")}
        collections={collections.map((c) => ({
          id: c.id,
          name: c.name,
          slug: c.slug,
          type: c.type,
          manualCount: c._count.products,
        }))}
        sizeCharts={sizeCharts.map((ch) => ({
          id: ch.id,
          name: ch.name,
          headers: Array.isArray(ch.headers) ? (ch.headers as string[]) : [],
          rowsCount: Array.isArray(ch.rows) ? (ch.rows as unknown[]).length : 0,
        }))}
      />
    </div>
  );
}
