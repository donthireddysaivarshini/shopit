import Link from "next/link";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { MediaLibrary } from "@/components/dashboard/media-library";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { checkPagePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { hasStorePermission } from "@/lib/rbac";

const PAGE_SIZE = 40;

export default async function MediaPage({
  params,
  searchParams,
}: {
  params: Promise<{ storeId: string }>;
  searchParams: Promise<{ q?: string; page?: string }>;
}) {
  const [{ storeId }, sp] = await Promise.all([params, searchParams]);
  const ctx = await checkPagePermission(storeId, "CATALOG_READ");
  if (!ctx.allowed) return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="view photos" />;

  const q = sp.q?.trim() ?? "";
  const page = Math.max(1, Math.floor(Number(sp.page)) || 1);
  const where = {
    storeId,
    ...(q
      ? {
          OR: [
            { alt: { contains: q, mode: "insensitive" as const } },
            { products: { some: { product: { name: { contains: q, mode: "insensitive" as const }, deletedAt: null } } } },
          ],
        }
      : {}),
  };
  const [total, assets] = await Promise.all([
    prisma.mediaAsset.count({ where }),
    prisma.mediaAsset.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE }),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const link = (n: number) => `/dashboard/stores/${storeId}/media?${new URLSearchParams({ ...(q ? { q } : {}), page: String(n) })}`;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-extrabold text-neutral-900">Photos</h1>
        <p className="mt-1 text-sm text-neutral-500">Every photo of your store. Use one photo in many places without uploading it again.</p>
      </div>
      <form method="get" className="flex gap-2">
        <Input name="q" defaultValue={q} aria-label="Search photos" placeholder="Search by description or product" className="max-w-xs" />
        <Button type="submit" variant="secondary">
          Search
        </Button>
      </form>
      <MediaLibrary
        storeId={storeId}
        canWrite={hasStorePermission(ctx.role, "CATALOG_WRITE") || hasStorePermission(ctx.role, "THEME_WRITE")}
        photos={assets.map((a) => ({ mediaId: a.id, url: a.url, alt: a.alt, width: a.width, height: a.height, bytes: a.bytes, kind: a.kind }))}
        searching={q !== ""}
      />
      {pages > 1 && (
        <nav aria-label="Pages" className="flex items-center gap-4 text-sm">
          {page > 1 && <Link href={link(page - 1)} className="underline">Previous</Link>}
          <span>
            Page {page} of {pages} ({total} photos)
          </span>
          {page < pages && <Link href={link(page + 1)} className="underline">Next</Link>}
        </nav>
      )}
    </div>
  );
}
