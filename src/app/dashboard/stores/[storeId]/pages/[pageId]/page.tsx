import Link from "next/link";
import { notFound } from "next/navigation";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { TextPageForm } from "@/components/dashboard/text-page-form";
import { upsertPageAction } from "@/lib/actions/page-actions";
import { checkPagePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";

/** "new" is a page that does not exist yet. */
export default async function EditPagePage({ params }: { params: Promise<{ storeId: string; pageId: string }> }) {
  const { storeId, pageId } = await params;
  const ctx = await checkPagePermission(storeId, "THEME_WRITE");
  if (!ctx.allowed) return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="manage pages" />;
  const page = pageId === "new" ? null : await prisma.page.findFirst({ where: { id: pageId, storeId } });
  if (!page && pageId !== "new") notFound();
  const menus = await prisma.menu.findMany({ where: { storeId, items: { none: { linkKind: "PAGE", linkRefId: page?.id ?? "" } } }, select: { id: true, name: true } });
  return (
    <div className="max-w-5xl space-y-6">
      <div>
        <Link href={`/dashboard/stores/${storeId}/pages`} className="text-xs underline">All pages</Link>
        <h1 className="mt-1 text-2xl font-extrabold text-neutral-900">{page?.title ?? "New page"}</h1>
      </div>
      <TextPageForm
        key={page?.updatedAt.toISOString() ?? "new"}
        kind="page"
        menus={menus}
        action={upsertPageAction.bind(null, storeId, page?.id ?? null)}
        saved={{ title: page?.title ?? "", slug: page?.slug, contentMd: page?.contentMd ?? "", published: page?.isPublished ?? true, seoTitle: page?.seoTitle ?? null, seoDescription: page?.seoDescription ?? null, updatedAt: page?.updatedAt.toISOString() ?? null }}
      />
    </div>
  );
}
