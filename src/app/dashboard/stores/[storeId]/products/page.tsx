import Link from "next/link";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { DeleteProductButton } from "@/components/dashboard/delete-product-button";
import { BulkEdit, ProductRowButton } from "@/components/dashboard/product-list-tools";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { getCategoryChoices } from "@/lib/catalog/form-data";
import { listProducts, type ProductListQuery } from "@/lib/catalog/product-list";
import { checkPagePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { thumbnailUrl } from "@/lib/image-sizes";
import { formatPaise } from "@/lib/money";
import { hasStorePermission } from "@/lib/rbac";

const STATUS_LABEL = { ACTIVE: "Active", DRAFT: "Draft", ARCHIVED: "Archived" };

export default async function ProductsPage({ params, searchParams }: { params: Promise<{ storeId: string }>; searchParams: Promise<ProductListQuery> }) {
  const [{ storeId }, query] = await Promise.all([params, searchParams]);
  const ctx = await checkPagePermission(storeId, "CATALOG_READ");
  if (!ctx.allowed) {
    return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="view products" />;
  }
  const canWrite = hasStorePermission(ctx.role, "CATALOG_WRITE");
  const canEditRows = canWrite && query.status !== "DELETED";
  const base = `/dashboard/stores/${storeId}/products`;

  const [{ items, total, page, pages }, categories, collections] = await Promise.all([
    listProducts(storeId, query),
    getCategoryChoices(storeId),
    prisma.collection.findMany({ where: { storeId }, orderBy: { name: "asc" }, select: { id: true, name: true, type: true } }),
  ]);
  const { page: _page, ...filters } = query;
  void _page;
  const active = Object.entries(filters).filter((entry): entry is [string, string] => Boolean(entry[1]));
  const pageLink = (n: number) => `${base}?${new URLSearchParams([...active, ["page", String(n)]])}`;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-extrabold text-neutral-900">Products</h1>
        <div className="flex flex-wrap items-center gap-2">
          <a href={`/api/stores/${storeId}/products/export`} className="rounded-lg border border-neutral-300 bg-white px-4 py-2 text-sm font-medium hover:border-black">
            Export
          </a>
          {canWrite && (
            <>
              <Link href={`${base}/import`} className="rounded-lg border border-neutral-300 bg-white px-4 py-2 text-sm font-medium hover:border-black">
                Import
              </Link>
              <Link href={`${base}/new`}>
                <Button>+ Add product</Button>
              </Link>
            </>
          )}
        </div>
      </div>

      <form method="get" className="flex flex-wrap items-center gap-2">
        <Input name="q" defaultValue={query.q} aria-label="Search products" placeholder="Name, SKU or barcode" className="max-w-52" />
        <Select name="status" defaultValue={query.status ?? ""} aria-label="Status" className="max-w-36">
          <option value="">All statuses</option>
          <option value="ACTIVE">Active</option>
          <option value="DRAFT">Draft</option>
          <option value="ARCHIVED">Archived</option>
          <option value="DELETED">Deleted</option>
        </Select>
        <Select name="category" defaultValue={query.category ?? ""} aria-label="Category" className="max-w-44">
          <option value="">All categories</option>
          <option value="none">Without category</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
        <Select name="collection" defaultValue={query.collection ?? ""} aria-label="Collection" className="max-w-44">
          <option value="">All collections</option>
          {collections.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
        <Select name="stock" defaultValue={query.stock ?? ""} aria-label="Stock" className="max-w-36">
          <option value="">Any stock</option>
          <option value="in">In stock</option>
          <option value="low">Low stock</option>
          <option value="out">Out of stock</option>
        </Select>
        <Input name="tag" defaultValue={query.tag} aria-label="Tag" placeholder="Tag" className="max-w-28" />
        <Button type="submit" variant="secondary">Search</Button>
        {active.length > 0 && <Link href={base} className="text-sm underline">Clear</Link>}
      </form>

      {items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-neutral-300 p-12 text-center text-neutral-500">
          {active.length > 0 ? "No matching products found." : "No products yet. Add your first product, or import a spreadsheet."}
        </div>
      ) : (
        <BulkEdit storeId={storeId} categories={categories} collections={collections.filter((c) => c.type === "MANUAL")}>
        <div className="relative overflow-x-auto rounded-xl border border-neutral-200 bg-white">
          <table className="w-full text-sm">
            <thead className="border-b border-neutral-200 bg-neutral-50 text-left text-xs uppercase text-neutral-500">
              <tr>
                {canEditRows && <th className="px-4 py-3"><span className="sr-only">Select</span></th>}
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Stock</th>
                <th className="px-4 py-3">Price</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {items.map((product) => {
                const counts = product.variants.length > 0 ? product.variants.map((v) => v.inventory) : [product.inventory];
                const stock = counts.reduce((sum, n) => sum + n, 0);
                return (
                  <tr key={product.id}>
                    {canEditRows && (
                      <td className="px-4 py-3">
                        <input type="checkbox" name="productId" value={product.id} aria-label={`Select ${product.name}`} />
                      </td>
                    )}
                    <td className="px-4 py-3 font-medium text-neutral-900">
                      <span className="flex items-center gap-3">
                        {product.images[0] ? (
                          // eslint-disable-next-line @next/next/no-img-element -- store photos come from any configured CDN host
                          <img src={thumbnailUrl(product.images[0])} alt="" loading="lazy" className="h-10 w-10 rounded object-cover" />
                        ) : (
                          <span className="h-10 w-10 rounded bg-neutral-100" title="No photo" />
                        )}
                        <span>
                          {product.name}
                          {product.isSample && <span className="ml-2 rounded bg-neutral-100 px-1.5 py-0.5 text-[10px] font-bold">SAMPLE</span>}
                          {product.sku && <span className="block font-mono text-xs font-normal text-neutral-500">{product.sku}</span>}
                        </span>
                      </span>
                    </td>
                    <td className="px-4 py-3">{product.deletedAt ? "Deleted" : STATUS_LABEL[product.status]}</td>
                    <td className="px-4 py-3">
                      {product.trackInventory ? stock : "Not tracked"}
                      {product.trackInventory && product.variants.length > 0 && ` in ${product.variants.length} variants`}
                      {product.trackInventory && counts.some((n) => n <= product.lowStockThreshold) && (
                        <span className="ml-1.5 rounded bg-neutral-100 px-1.5 py-0.5 text-[10px] font-bold">Low</span>
                      )}
                    </td>
                    <td className="px-4 py-3">{formatPaise(product.priceInPaise)}</td>
                    <td className="px-4 py-3 text-neutral-500">{product.category?.name ?? "-"}</td>
                    <td className="px-4 py-3 text-right">
                      {canWrite && product.deletedAt && <ProductRowButton storeId={storeId} productId={product.id} name={product.name} action="restore" />}
                      {canEditRows && (
                        <span className="flex justify-end gap-3">
                          <Link href={`${base}/${product.id}`} className="text-sm text-neutral-900 hover:underline">Edit</Link>
                          <ProductRowButton storeId={storeId} productId={product.id} name={product.name} action="duplicate" />
                          <DeleteProductButton storeId={storeId} productId={product.id} />
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        </BulkEdit>
      )}
      <nav aria-label="Pages" className="flex items-center gap-4 text-sm text-neutral-600">
        {page > 1 && <Link href={pageLink(page - 1)} className="underline">Previous</Link>}
        <span>{total} products{pages > 1 && `, page ${page} of ${pages}`}</span>
        {page < pages && <Link href={pageLink(page + 1)} className="underline">Next</Link>}
      </nav>
    </div>
  );
}
