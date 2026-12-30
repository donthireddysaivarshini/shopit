import Link from "next/link";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { MessageReadButton } from "@/components/dashboard/message-read-button";
import { checkPagePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";

const PER_PAGE = 30;
const date = (d: Date) => d.toLocaleDateString("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" });

/** Messages from the contact form, new ones first. */
export default async function MessagesPage({ params, searchParams }: { params: Promise<{ storeId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ storeId }, sp] = await Promise.all([params, searchParams]);
  const ctx = await checkPagePermission(storeId, "THEME_WRITE");
  if (!ctx.allowed) return <AccessDenied storeId={storeId} role={ctx.role} requiredPermissionLabel="read messages" />;
  const page = Math.min(10_000, Math.max(1, Math.floor(Number([sp.page].flat()[0])) || 1));
  const [messages, total] = await Promise.all([
    prisma.contactSubmission.findMany({ where: { storeId }, orderBy: [{ isRead: "asc" }, { createdAt: "desc" }, { id: "asc" }], skip: (page - 1) * PER_PAGE, take: PER_PAGE }),
    prisma.contactSubmission.count({ where: { storeId } }),
  ]);
  const base = `/dashboard/stores/${storeId}/inbox`;
  return (
    <div className="max-w-3xl space-y-6">
      <h1 className="text-2xl font-extrabold text-neutral-900">Messages</h1>
      {messages.length === 0 && <p className="text-sm text-neutral-600">No messages yet. Messages from the contact page of your shop appear here.</p>}
      <ul className="space-y-2">
        {messages.map((m) => (
          <li key={m.id} className={`rounded-xl border bg-white p-4 text-sm ${m.isRead ? "border-neutral-200" : "border-neutral-900"}`}>
            <p className="flex justify-between gap-4"><span className="font-semibold">{m.name}{!m.isRead && <span className="ml-2 rounded bg-black px-2 py-0.5 text-xs text-white">New</span>}</span><span className="text-xs text-neutral-600">{date(m.createdAt)}</span></p>
            <p className="text-xs text-neutral-600"><a href={`mailto:${m.email}`} className="underline">{m.email}</a>{m.phone && `, ${m.phone}`}</p>
            <p className="my-2 whitespace-pre-line">{m.message}</p>
            <MessageReadButton storeId={storeId} messageId={m.id} isRead={m.isRead} />
          </li>
        ))}
      </ul>
      {total > PER_PAGE && (
        <nav aria-label="Pages" className="flex gap-4 text-sm">
          {page > 1 && <Link href={`${base}?page=${page - 1}`} className="underline">Newer</Link>}
          {page * PER_PAGE < total && <Link href={`${base}?page=${page + 1}`} className="underline">Older</Link>}
        </nav>
      )}
    </div>
  );
}
