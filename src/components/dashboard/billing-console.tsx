"use client";

import clsx from "clsx";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { TableBody, TableContainer, TableHead } from "@/components/ui/table";
import { cancelSubscriptionAction, subscribeToPlanAction, type BillingActionState } from "@/lib/actions/billing-actions";
import type { Amounts, BillingCycle } from "@/lib/billing/pricing";
import { formatPaise } from "@/lib/money";

type Current = { planId: string; planName: string; status: string; cycle: BillingCycle; open: boolean; trialEnds: string | null; graceEnds: string | null; paidUntil: string | null; cancelled: boolean; hasPaid: boolean; renewalInPaise: number | null };
type Next = { planName: string; cycle: BillingCycle; totalInPaise: number; startsAt: string | null };

/** One sentence: where the merchant stands and what happens next. */
function situation(c: Current | null, next: Next | null): { text: string; urgent: boolean } {
  const then = next && `${next.planName} (${next.cycle === "YEARLY" ? "yearly" : "monthly"}, ${formatPaise(next.totalInPaise)}) starts${next.startsAt ? ` on ${next.startsAt}` : " soon"}.`;
  if (!c || c.status === "PENDING") return { text: "You have no plan yet. Choose one below.", urgent: true };
  if (!c.open) return { text: c.hasPaid ? "Your plan is not paid, so shoppers see a \"temporarily closed\" page. Choose a plan and your shop opens again within a minute." : "Your free trial has ended, so shoppers see a \"temporarily closed\" page. Choose a plan and your shop opens again within a minute.", urgent: true };
  if (c.status === "TRIALING") return { text: `Free trial until ${c.trialEnds}. ${then ?? "Choose a plan before that day. You pay nothing before the trial is over."}`, urgent: false };
  if (c.status === "PAST_DUE") return c.hasPaid || !next ? { text: `The last payment did not work. Your shop stays open until ${c.graceEnds}. The payment is tried again by itself; if your card or account has changed, choose a plan again below.`, urgent: true } : { text: "We are waiting for your first payment. Your shop stays open.", urgent: false };
  if (then) return { text: `Paid until ${c.paidUntil}. ${then}`, urgent: false };
  if (c.cancelled) return { text: `Cancelled. Your shop stays open until ${c.paidUntil}. Nothing more is charged.`, urgent: true };
  return { text: `Paid until ${c.paidUntil}.${c.renewalInPaise ? ` The next payment is ${formatPaise(c.renewalInPaise)}.` : ""}`, urgent: false };
}

export function BillingConsole({ storeId, plans, current, next, waiting, usage, invoices, taxNote }: {
  storeId: string;
  taxNote: string;
  plans: { id: string; name: string; features: string[]; monthly: Amounts; yearly: Amounts | null }[];
  current: Current | null;
  next: Next | null;
  /** A payment page was opened a moment ago and nothing has arrived yet. */
  waiting: boolean;
  usage: { products: number; maxProducts: number; staff: number; maxStaff: number; customDomain: boolean; analyticsDays: number };
  invoices: { id: string; number: string; date: string; plan: string; gstInPaise: number; totalInPaise: number }[];
}) {
  const router = useRouter();
  const [cycle, setCycle] = useState<BillingCycle>(current?.cycle ?? "MONTHLY");
  const [couponCode, setCouponCode] = useState("");
  const [state, choose, opening] = useActionState(subscribeToPlanAction.bind(null, storeId), { error: null } as BillingActionState);
  const [asking, setAsking] = useState(false);
  const [cancelled, setCancelled] = useState<BillingActionState>({ error: null });
  const [cancelling, startCancel] = useTransition();
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => router.refresh(), 5_000);
    return () => clearInterval(timer);
  }, [waiting, router]);

  const { text, urgent } = situation(current, next);
  const canCancel = current && !current.cancelled && (next !== null || current.renewalInPaise !== null || (current.status === "PAST_DUE" && current.hasPaid));
  const yearlySaves = plans.some((p) => p.yearly && p.yearly.baseInPaise < p.monthly.baseInPaise * 12);

  return (
    <div className="space-y-8">
      <section aria-label="Your plan" className={clsx("rounded-2xl border bg-white p-6", urgent ? "border-neutral-900" : "border-neutral-200")}>
        <h2 className="text-xl font-bold">{current?.planName ?? "No plan"}</h2>
        <p role="status" className="mt-2 text-sm text-neutral-800">{waiting ? "We are waiting for the confirmation of your payment. This page updates by itself." : text}</p>
        <dl className="mt-5 grid gap-3 border-t border-neutral-100 pt-4 text-sm sm:grid-cols-4">
          <div><dt className="text-neutral-600">Products</dt><dd className="font-semibold">{usage.products} of {usage.maxProducts >= 100_000 ? "unlimited" : usage.maxProducts}</dd></div>
          <div><dt className="text-neutral-600">People</dt><dd className="font-semibold">{usage.staff} of {usage.maxStaff}</dd></div>
          <div><dt className="text-neutral-600">Own domain</dt><dd className="font-semibold">{usage.customDomain ? "Included" : "Not included"}</dd></div>
          <div><dt className="text-neutral-600">Reports go back</dt><dd className="font-semibold">{usage.analyticsDays} days</dd></div>
        </dl>
        {canCancel && <button type="button" className="mt-4 min-h-10 text-sm underline" onClick={() => setAsking(true)}>Cancel my plan</button>}
        {(cancelled.error || cancelled.success) && <p role={cancelled.error ? "alert" : "status"} className="mt-3 text-sm">{cancelled.error ?? cancelled.success}</p>}
      </section>
      <Modal open={asking} onClose={() => setAsking(false)} title="Cancel your plan?">
        <div className="space-y-4 text-sm">
          <p>{current?.paidUntil && current.status === "ACTIVE" ? `Your shop stays open until ${current.paidUntil}. After that shoppers see a "temporarily closed" page.` : "No payment will be taken."} Your products, orders and design are kept.</p>
          <Button type="button" disabled={cancelling} onClick={() => startCancel(async () => {
            setCancelled(await cancelSubscriptionAction(storeId));
            setAsking(false);
          })}>{cancelling ? "Cancelling..." : "Yes, cancel my plan"}</Button>
        </div>
      </Modal>

      <section aria-label="Choose a plan" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div role="group" aria-label="Pay" className="flex rounded-xl border border-neutral-200 bg-white p-1">
            {([["MONTHLY", "Monthly"], ["YEARLY", yearlySaves ? "Yearly, costs less" : "Yearly"]] as const).map(([key, label]) => (
              <button key={key} type="button" aria-pressed={cycle === key} onClick={() => setCycle(key)} className={clsx("min-h-10 rounded-lg px-4 text-sm font-semibold", cycle === key ? "bg-neutral-900 text-white" : "text-neutral-700")}>{label}</button>
            ))}
          </div>
          <div className="w-full sm:w-56">
            <Label htmlFor="billing-coupon">Discount code (optional)</Label>
            <Input id="billing-coupon" autoComplete="off" value={couponCode} onChange={(e) => setCouponCode(e.target.value.toUpperCase())} />
          </div>
        </div>
        {state.error && <p role="alert" className="rounded-xl border border-neutral-900 p-4 text-sm">{state.error}</p>}
        <div className="grid gap-5 md:grid-cols-3">
          {plans.map((plan) => {
            const price = cycle === "YEARLY" ? plan.yearly : plan.monthly;
            const inUse = current?.status === "ACTIVE" && current.planId === plan.id && current.cycle === cycle && !current.cancelled && !next;
            return (
              <article key={plan.id} aria-label={plan.name} className={clsx("flex flex-col justify-between rounded-2xl border bg-white p-6", inUse ? "border-black ring-1 ring-black" : "border-neutral-200")}>
                <div>
                  <h3 className="text-lg font-bold">{plan.name}</h3>
                  {price ? (
                    <>
                      <p className="mt-2 text-3xl font-extrabold">{formatPaise(price.subtotalInPaise)}<span className="text-sm font-normal text-neutral-600"> a {cycle === "YEARLY" ? "year" : "month"}</span></p>
                      <p className="mt-1 text-xs text-neutral-600">{taxNote}{price.gstInPaise > 0 && `: you pay ${formatPaise(price.totalInPaise)}`}</p>
                    </>
                  ) : <p className="mt-2 text-sm text-neutral-600">Only by the month.</p>}
                  <ul className="mt-4 space-y-1.5 text-sm text-neutral-700">{plan.features.map((f) => <li key={f}>✓ {f}</li>)}</ul>
                </div>
                {inUse ? <p className="mt-6 text-center text-sm font-semibold">Your plan</p> : price && (
                  <form action={choose} className="mt-6">
                    <input type="hidden" name="planId" value={plan.id} />
                    <input type="hidden" name="billingCycle" value={cycle} />
                    <input type="hidden" name="couponCode" value={couponCode} />
                    <Button type="submit" disabled={opening} className="w-full">{opening ? "Opening..." : `Choose ${plan.name}`}</Button>
                  </form>
                )}
              </article>
            );
          })}
        </div>
        <p className="text-xs text-neutral-600">You allow the payments once, on the page of Razorpay, by UPI, card or bank account. {current?.open && (current.status === "TRIALING" || current.status === "ACTIVE") ? "A new plan starts when the time you have now is over, so no day is paid twice." : "Your shop opens right after the payment."}</p>
      </section>

      <section aria-label="Invoices" className="space-y-3">
        <h2 className="text-lg font-bold">Invoices from Shopit</h2>
        {invoices.length === 0 ? <p className="rounded-xl border border-dashed border-neutral-300 p-6 text-sm text-neutral-600">Your invoices appear here after the first payment.</p> : (
          <TableContainer>
            <TableHead><tr>{["Invoice", "Date", "Plan", "GST", "Total", ""].map((h) => <th key={h} className="px-4 py-3">{h || <span className="sr-only">Download</span>}</th>)}</tr></TableHead>
            <TableBody>
              {invoices.map((i) => (
                <tr key={i.id}>
                  <td className="px-4 py-3 font-mono text-xs font-semibold">{i.number}</td><td className="px-4 py-3 text-sm">{i.date}</td><td className="px-4 py-3 text-sm capitalize">{i.plan}</td>
                  <td className="px-4 py-3">{formatPaise(i.gstInPaise)}</td><td className="px-4 py-3 font-semibold">{formatPaise(i.totalInPaise)}</td>
                  <td className="px-4 py-3"><a href={`/api/stores/${storeId}/billing/invoices/${i.id}/pdf`} aria-label={`Download invoice ${i.number}`} className="text-sm underline">PDF</a></td>
                </tr>
              ))}
            </TableBody>
          </TableContainer>
        )}
      </section>
    </div>
  );
}
