import { AccessDenied } from "@/components/dashboard/access-denied";
import { ReviewToggle } from "@/components/dashboard/review-toggle";
import { checkPagePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";

const date = (d: Date) => d.toLocaleDateString("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" });

/** Messages from the contact form and product reviews. Their own full screens come in Phase 13. */
export default async function InboxPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const ctx = await checkPagePermission(storeId, "THEME_WRITE");
  if (!ctx.allowed) return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="read messages" />;
  const [messages, reviews] = await Promise.all([
    prisma.contactSubmission.findMany({ where: { storeId }, orderBy: { createdAt: "desc" }, take: 30 }),
    prisma.review.findMany({ where: { product: { storeId } }, include: { product: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: 30 }),
  ]);
  const card = "rounded-xl border border-neutral-200 bg-white p-4 text-sm";
  return (
    <div className="max-w-3xl space-y-10">
      <h1 className="text-2xl font-extrabold text-neutral-900">Inbox &amp; reviews</h1>
      <section className="space-y-3">
        <h2 className="text-lg font-bold">Messages</h2>
        {messages.length === 0 && <p className="text-sm text-neutral-500">No messages yet.</p>}
        <ul className="space-y-2">
          {messages.map((m) => (
            <li key={m.id} className={card}>
              <p className="flex justify-between gap-4"><span className="font-semibold">{m.name}</span><span className="text-xs text-neutral-500">{date(m.createdAt)}</span></p>
              <p className="text-xs text-neutral-500"><a href={`mailto:${m.email}`} className="underline">{m.email}</a>{m.phone && `, ${m.phone}`}</p>
              <p className="mt-2 whitespace-pre-line">{m.message}</p>
            </li>
          ))}
        </ul>
      </section>
      <section className="space-y-3">
        <h2 className="text-lg font-bold">Reviews</h2>
        {reviews.length === 0 && <p className="text-sm text-neutral-500">No reviews yet.</p>}
        <ul className="space-y-2">
          {reviews.map((r) => (
            <li key={r.id} className={`${card} flex items-start justify-between gap-4`}>
              <div>
                <p className="font-semibold">{r.product.name}: {r.rating} of 5 stars by {r.authorName}</p>
                <p className="mt-1 whitespace-pre-line">{r.comment}</p>
              </div>
              <ReviewToggle storeId={storeId} reviewId={r.id} isApproved={r.isApproved} />
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
