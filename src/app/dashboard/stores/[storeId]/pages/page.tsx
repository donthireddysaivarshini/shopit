import Link from "next/link";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { DeletePageButton } from "@/components/dashboard/delete-page-button";
import { Button } from "@/components/ui/button";
import { checkPagePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { previewPath } from "@/lib/preview";

export default async function PagesPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const ctx = await checkPagePermission(storeId, "THEME_WRITE");
  if (!ctx.allowed) return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="manage pages" />;
  const [pages, links] = await Promise.all([
    prisma.page.findMany({ where: { storeId }, orderBy: { updatedAt: "desc" } }),
    prisma.menuItem.findMany({ where: { storeId, linkKind: "PAGE" }, select: { linkRefId: true, menu: { select: { name: true } } } }),
  ]);
  return (
    <div className="max-w-4xl space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-extrabold text-neutral-900">Pages</h1>
        <Link href={`/dashboard/stores/${storeId}/pages/new`}><Button>+ New page</Button></Link>
      </div>
      {pages.length === 0 && <p className="rounded-xl border border-dashed border-neutral-300 p-12 text-center text-sm text-neutral-500">No pages yet. Write one about your brand, or answers to common questions.</p>}
      <ul className="space-y-2">
        {pages.map((page) => {
          const menus = [...new Set(links.filter((l) => l.linkRefId === page.id).map((l) => l.menu.name))];
          return (
            <li key={page.id} className="flex flex-wrap items-center gap-4 rounded-xl border border-neutral-200 bg-white px-4 py-3 text-sm">
              <span className="flex-1">
                <span className="font-semibold">{page.title}</span> <span className="text-neutral-500">/pages/{page.slug}</span>
                <span className="block text-xs text-neutral-500">
                  {page.isPublished ? "Published" : "Draft"}{menus.length > 0 && `, in ${menus.join(" and ")}`}, changed {page.updatedAt.toLocaleDateString("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" })}
                </span>
              </span>
              <a href={previewPath(storeId, `/pages/${page.slug}`)} target="_blank" rel="noreferrer" className="text-xs underline">View</a>
              <Link href={`/dashboard/stores/${storeId}/pages/${page.id}`} aria-label={`Edit ${page.title}`} className="text-xs underline">Edit</Link>
              {!page.isSystem && <DeletePageButton storeId={storeId} pageId={page.id} title={page.title} menus={menus} />}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
