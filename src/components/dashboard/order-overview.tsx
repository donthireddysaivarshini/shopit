import clsx from "clsx";
import { Check } from "lucide-react";
import { STORE_EMAILS } from "@/lib/notifications/events";

const time = (d: Date) => d.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });

/** Where the order is, and next to it the two facts that go their own way: money and goods (ADR-019). */
export function OrderPath({ steps, at, times, stopped, reason, payment, delivery }: { steps: string[]; /** Null: stopped. */ at: number | null; times: (Date | null)[]; stopped: string; reason: string | null; payment: string; delivery: string }) {
  return (
    <section aria-label="Progress of the order" className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-5">
      {at === null ? <p className="text-sm"><strong>{stopped}.</strong>{reason && ` Reason: ${reason}`}</p> : (
        <ol className="grid gap-3 sm:auto-cols-fr sm:grid-flow-col sm:gap-2">
          {steps.map((step, i) => {
            const done = i < at || at === steps.length - 1;
            return (
              <li key={step} aria-current={i === at ? "step" : undefined} className="flex items-start gap-2 text-sm sm:block">
                <span className="flex items-center gap-2">
                  <span aria-hidden className={clsx("flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs font-semibold", done ? "border-black bg-black text-white" : i === at ? "border-2 border-black" : "border-neutral-300 text-neutral-500")}>{done ? <Check className="h-4 w-4" /> : i + 1}</span>
                  {i < steps.length - 1 && <span aria-hidden className={clsx("h-0.5 flex-1 max-sm:hidden", i < at ? "bg-black" : "bg-neutral-200")} />}
                </span>
                <span className={clsx("block sm:mt-1", i > at && "text-neutral-500")}><span className={clsx(i === at && "font-bold")}>{step}</span>{i <= at && times[i] && <span className="block text-xs text-neutral-600">{time(times[i])}</span>}</span>
              </li>
            );
          })}
        </ol>
      )}
      <dl className="flex flex-wrap gap-x-10 gap-y-2 border-t border-neutral-100 pt-3 text-sm">
        <div className="flex gap-2"><dt className="text-neutral-600">Payment:</dt><dd className="font-semibold">{payment}</dd></div>
        <div className="flex gap-2"><dt className="text-neutral-600">Delivery:</dt><dd className="font-semibold">{delivery}</dd></div>
      </dl>
    </section>
  );
}

type Message = { id: string; eventType: string; channel: string; recipient: string; status: string; provider: string; errorMessage: string | null; createdAt: Date; sentAt: Date | null };
/** Says "sent" only when a real email service took the message. */
function messageState(m: Message): string {
  if (m.status === "SENT") return m.provider === "LOCAL_CAPTURE" ? "Not sent: no email service is connected, only a test copy was kept" : `Sent ${time(m.sentAt ?? m.createdAt)}`;
  if (m.status === "FAILED") return `Not sent: ${m.errorMessage ?? "the email service refused it"}`;
  if (m.status.startsWith("SKIPPED")) return `Not sent: ${m.errorMessage ?? "not needed any more"}`;
  return "Waiting to be sent";
}
export function OrderMessages({ messages }: { messages: Message[] }) {
  return (
    <section className="rounded-2xl border border-neutral-200 bg-white p-5">
      <h2 className="mb-3 text-sm font-bold text-neutral-900">Emails to the customer</h2>
      {messages.length === 0 ? <p className="text-sm text-neutral-700">None so far.</p> : (
        <ul className="space-y-2 text-sm">
          {messages.map((m) => <li key={m.id}>{(STORE_EMAILS as Record<string, { label: string }>)[m.eventType]?.label ?? m.eventType}, to {m.recipient}<span className="block text-neutral-700">{messageState(m)}</span></li>)}
        </ul>
      )}
    </section>
  );
}
