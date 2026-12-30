import Link from "next/link";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { ReviewCard, ReviewSettingsForm } from "@/components/dashboard/reviews-manager";
import { checkPagePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { hasStorePermission } from "@/lib/rbac";
import { readReviewSettings } from "@/lib/store-settings";

const PER_PAGE = 20;
const TABS = [["PENDING", "Waiting"], ["APPROVED", "Public"], ["REJECTED", "Not public"]] as const;

export default async function ReviewsPage({ params, searchParams }: { params: Promise<{ storeId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ storeId }, sp] = await Promise.all([params, searchParams]);
  const ctx = await checkPagePermission(storeId, "CATALOG_WRITE");
  if (!ctx.allowed) return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="manage reviews" />;
  const status = TABS.find(([key]) => key === sp.status)?.[0] ?? "PENDING";
  const page = Math.min(10_000, Math.max(1, Math.floor(Number([sp.page].flat()[0])) || 1));
  const [counts, reviews, store] = await Promise.all([
    prisma.review.groupBy({ by: ["status"], where: { storeId }, _count: true }),
    prisma.review.findMany({
      where: { storeId, status }, orderBy: [{ createdAt: "desc" }, { id: "asc" }], skip: (page - 1) * PER_PAGE, take: PER_PAGE,
      include: { product: { select: { name: true } }, media: { orderBy: { position: "asc" }, include: { media: { select: { url: true } } } } },
    }),
    prisma.store.findUniqueOrThrow({ where: { id: storeId }, select: { settings: true } }),
  ]);
  const count = (key: string) => counts.find((c) => c.status === key)?._count ?? 0;
  const pages = Math.ceil(count(status) / PER_PAGE);
  const href = (to: string, p = 1) => `/dashboard/stores/${storeId}/reviews?status=${to}${p > 1 ? `&page=${p}` : ""}`;
  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-neutral-900">Reviews</h1>
        <p className="mt-1 text-sm text-neutral-600">Only people who received the item can write one. You cannot change their words or stars. Please don&apos;t reject an honest review only because it is negative: answer it instead. Reviews you show first can also appear on your home page: choose them in the section &quot;Customer quotes&quot;.</p>
      </div>
      <nav aria-label="Reviews by state" className="flex flex-wrap gap-2 text-sm">
        {TABS.map(([key, label]) => <Link key={key} href={href(key)} aria-current={key === status ? "page" : undefined} className={`rounded-lg border px-3 py-2 ${key === status ? "border-black bg-black text-white" : "border-neutral-300 bg-white"}`}>{label} ({count(key)})</Link>)}
      </nav>
      {reviews.length === 0 && <p className="text-sm text-neutral-600">{status === "PENDING" ? "No reviews are waiting for you." : "No reviews here."}</p>}
      <ul className="space-y-3">
        {reviews.map((r) => (
          <ReviewCard key={r.id} storeId={storeId} review={{
            id: r.id, product: r.product.name, rating: r.rating, title: r.title, comment: r.comment, author: [r.authorName, r.authorLocation].filter(Boolean).join(", "), date: r.createdAt.toLocaleDateString("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" }),
            status: r.status, isFeatured: r.isFeatured, isVerifiedBuyer: r.isVerifiedBuyer, reply: r.merchantReply, photos: r.media.map((m) => ({ mediaId: m.mediaId, url: m.media.url })),
          }} />
        ))}
      </ul>
      {pages > 1 && (
        <nav aria-label="Pages" className="flex items-center gap-4 text-sm">
          {page > 1 && <Link href={href(status, page - 1)} className="underline">Newer</Link>}
          <span>Page {page} of {pages}</span>
          {page < pages && <Link href={href(status, page + 1)} className="underline">Older</Link>}
        </nav>
      )}
      {hasStorePermission(ctx.role, "SETTINGS_WRITE") && <ReviewSettingsForm storeId={storeId} settings={readReviewSettings(store.settings)} />}
    </div>
  );
}
