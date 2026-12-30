import { formatPaise } from "@/lib/money";

const day = (d: Date) => d.toLocaleDateString("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" });
const RETURN_WORDS: Record<string, string> = { REQUESTED: "requested, the store will answer soon", APPROVED: "approved", PICKUP_SCHEDULED: "pickup arranged", RECEIVED: "the items arrived at the store", REFUNDED: "refunded", REJECTED: "declined" };

/** Refunds, returns and documents of an order (SF-ORD-03, 06). */
export function OrderMoney({ invoiceHref, order }: {
  invoiceHref: string;
  order: { invoice: { id: string } | null; creditNotes: { id: string; creditNoteNumber: string }[]; refunds: { id: string; amountInPaise: number; status: string; createdAt: Date; processedAt: Date | null }[]; returnRequests: { id: string; status: string; type: string; resolvedAt: Date | null; requestedAt: Date }[] };
}) {
  const refunds = order.refunds.filter((r) => r.status !== "FAILED");
  if (!order.invoice && refunds.length === 0 && order.returnRequests.length === 0) return null;
  return (
    <div className="space-y-4 text-left text-sm">
      {order.returnRequests.map((r) => <p key={r.id}>{r.type === "EXCHANGE" ? "Exchange" : "Return"} of {day(r.requestedAt)}: {r.type === "EXCHANGE" && r.status === "RECEIVED" && r.resolvedAt ? "done" : (RETURN_WORDS[r.status] ?? r.status)}</p>)}
      {refunds.map((r) => <p key={r.id}>Refund of {formatPaise(r.amountInPaise)}: {r.status === "PROCESSED" ? `sent back on ${day(r.processedAt ?? r.createdAt)}. Your bank may need 5 to 7 days.` : "on its way"}</p>)}
      {(order.invoice || order.creditNotes.length > 0) && (
        <p className="flex flex-wrap gap-x-6">
          {order.invoice && <a href={invoiceHref} className="inline-flex min-h-11 items-center underline underline-offset-4">Download invoice</a>}
          {order.creditNotes.map((n) => <a key={n.id} href={`${invoiceHref}?credit=${n.id}`} className="inline-flex min-h-11 items-center underline underline-offset-4">Credit note {n.creditNoteNumber}</a>)}
        </p>
      )}
    </div>
  );
}
