import Link from "next/link";
import { checkPagePermission } from "@/lib/dal";
import { hasStorePermission } from "@/lib/rbac";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { prisma } from "@/lib/db";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { formatPaise } from "@/lib/money";
import { DeleteProductButton } from "@/components/dashboard/delete-product-button";
import { ProductsCsvPanel } from "@/components/dashboard/products-csv-panel";

export default async function ProductsPage({
  params,
  searchParams,
}: {
  params: Promise<{ storeId: string }>;
  searchParams: Promise<{ q?: string; status?: string }>;
}) {
  const { storeId } = await params;
  const sp = await searchParams;
  const ctx = await checkPagePermission(storeId, "CATALOG_READ");
  if (!ctx.allowed) {
    return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="view products" />;
  }
  const canWrite = hasStorePermission(ctx.role, "CATALOG_WRITE");

  const query = sp.q?.trim() || "";
  const statusFilter = sp.status === "ACTIVE" || sp.status === "DRAFT" ? sp.status : undefined;

  const products = await prisma.product.findMany({
    where: {
      storeId,
      deletedAt: null,
      ...(statusFilter ? { status: statusFilter } : {}),
      ...(query
        ? {
            OR: [
              { name: { contains: query, mode: "insensitive" } },
              { sku: { contains: query, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    include: { _count: { select: { variants: { where: { isActive: true } } } } },
    orderBy: { createdAt: "desc" },
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-extrabold text-neutral-900">Products</h1>
        <div className="flex flex-wrap items-center gap-2">
          {canWrite && (
            <Link href={`/dashboard/stores/${storeId}/products/new`}>
              <Button>+ Add product</Button>
            </Link>
          )}
        </div>
      </div>

      {canWrite && <ProductsCsvPanel storeId={storeId} />}

      <form method="get" className="flex flex-wrap items-center gap-2">
        <Input name="q" defaultValue={query} placeholder="Search by product name or SKU..." className="max-w-xs" />
        <Select name="status" defaultValue={statusFilter ?? ""} className="w-40">
          <option value="">All statuses</option>
          <option value="ACTIVE">Active</option>
          <option value="DRAFT">Draft</option>
        </Select>
        <Button type="submit" variant="secondary">
          Search
        </Button>
      </form>

      {products.length === 0 ? (
        <div className="rounded-xl border border-dashed border-neutral-300 p-12 text-center text-neutral-500">
          No matching products found.
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-neutral-200 bg-white">
          <table className="w-full text-sm">
            <thead className="border-b border-neutral-200 bg-neutral-50 text-left text-xs uppercase text-neutral-500">
              <tr>
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">SKU</th>
                <th className="px-4 py-3">Price</th>
                <th className="px-4 py-3">Inventory</th>
                <th className="px-4 py-3">Variants</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {products.map((product) => (
                <tr key={product.id}>
                  <td className="px-4 py-3 font-medium text-neutral-900">
                    {product.name}
                    {product.isSample && (
                      <span className="ml-2 rounded bg-neutral-100 px-1.5 py-0.5 text-[10px] font-bold text-neutral-900">
                        SAMPLE
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-neutral-500">{product.sku || "—"}</td>
                  <td className="px-4 py-3">{formatPaise(product.priceInPaise)}</td>
                  <td className="px-4 py-3">
                    {product.trackInventory ? product.inventory : "Untracked"}
                    {product.trackInventory && product.inventory <= product.lowStockThreshold && (
                      <span className="ml-1.5 rounded bg-neutral-100 px-1.5 py-0.5 text-[10px] font-bold text-neutral-900">
                        Low
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-neutral-500">{product._count.variants}</td>
                  <td className="px-4 py-3">{product.isActive ? "Visible" : "Hidden"}</td>
                  <td className="px-4 py-3 text-right">
                    {canWrite && (
                      <div className="flex justify-end gap-3">
                        <Link
                          href={`/dashboard/stores/${storeId}/products/${product.id}`}
                          className="text-sm text-neutral-900 hover:underline"
                        >
                          Edit
                        </Link>
                        <DeleteProductButton storeId={storeId} productId={product.id} />
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
