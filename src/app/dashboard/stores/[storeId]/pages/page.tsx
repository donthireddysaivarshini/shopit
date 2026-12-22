import { checkPagePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { PagesAndInboxManager } from "@/components/dashboard/pages-and-inbox-manager";

export default async function PagesAndInboxPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const ctx = await checkPagePermission(storeId, "THEME_WRITE");
  if (!ctx.allowed) {
    return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="manage storefront pages & inbox" />;
  }

  const [pages, menuItems, submissions, reviews] = await Promise.all([
    prisma.page.findMany({ where: { storeId }, orderBy: { createdAt: "desc" } }),
    prisma.menuItem.findMany({ where: { storeId }, orderBy: { sortOrder: "asc" } }),
    prisma.contactSubmission.findMany({ where: { storeId }, orderBy: { createdAt: "desc" }, take: 30 }),
    prisma.review.findMany({
      where: { product: { storeId } },
      include: { product: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
      take: 30,
    }),
  ]);

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-3xl font-extrabold text-neutral-900">Pages, Navigation &amp; Inbox</h1>
        <p className="mt-1 text-sm text-neutral-500">
          Publish custom storefront pages, configure navigation menus, moderate reviews, and reply to inquiries.
        </p>
      </div>

      <PagesAndInboxManager
        storeId={storeId}
        subdomain={ctx.store.subdomain}
        pages={pages.map((p) => ({ id: p.id, slug: p.slug, title: p.title }))}
        menuItems={menuItems.map((m) => ({ id: m.id, location: m.location, label: m.label, url: m.url }))}
        submissions={submissions.map((s) => ({
          id: s.id,
          name: s.name,
          email: s.email,
          phone: s.phone,
          message: s.message,
          createdAt: s.createdAt.toISOString(),
        }))}
        reviews={reviews.map((r) => ({
          id: r.id,
          productName: r.product.name,
          authorName: r.authorName,
          rating: r.rating,
          comment: r.comment,
          isApproved: r.isApproved,
        }))}
      />
    </div>
  );
}
