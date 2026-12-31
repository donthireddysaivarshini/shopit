"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { kitchenStepAction, pauseOrdersAction } from "@/lib/actions/food-actions";
import type { KitchenTicket } from "@/lib/ordering/kitchen";

const COLUMNS = [["NEW", "To cook"], ["READY", "Ready"], ["ON_THE_WAY", "On the way"]] as const;
const clock = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

export function KitchenBoard({ storeId, tickets, paused, state, canWrite }: { storeId: string; tickets: KitchenTicket[]; paused: boolean; state: string; canWrite: boolean }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, begin] = useTransition();
  // New orders appear without touching the screen.
  useEffect(() => {
    const timer = setInterval(() => document.visibilityState === "visible" && router.refresh(), 20_000);
    return () => clearInterval(timer);
  }, [router]);
  const run = (work: () => Promise<{ error: string | null }>) => begin(async () => {
    setError((await work()).error);
    router.refresh();
  });
  const step = (t: KitchenTicket, to: "READY" | "ON_THE_WAY" | "DONE", label: string) => (
    <button type="button" disabled={pending} aria-label={`${label}: order ${t.orderNumber}`} className="min-h-12 flex-1 rounded-lg bg-neutral-950 px-4 text-sm font-semibold text-white disabled:opacity-50" onClick={() => run(() => kitchenStepAction(storeId, t.id, to))}>{label}</button>
  );
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-neutral-200 bg-white p-4 text-sm">
        <p role="status"><strong>{paused ? "Paused" : "Taking orders"}</strong> {state}</p>
        {canWrite && <button type="button" disabled={pending} className="min-h-11 rounded-lg border border-neutral-950 px-4 font-medium" onClick={() => run(() => pauseOrdersAction(storeId, !paused))}>{paused ? "Take orders again" : "Pause new orders"}</button>}
      </div>
      {error && <p role="alert" className="text-sm font-medium">{error}</p>}
      <div className="grid items-start gap-5 lg:grid-cols-3">
        {COLUMNS.map(([key, title]) => {
          const list = tickets.filter((t) => t.column === key);
          return (
            <section key={key} aria-labelledby={`column-${key}`}>
              <h2 id={`column-${key}`} className="mb-3 text-lg font-semibold">{title} ({list.length})</h2>
              {list.length === 0 && <p className="text-sm text-neutral-600">Nothing here.</p>}
              <ul className="space-y-4">
                {list.map((t) => (
                  <li key={t.id} className="space-y-3 rounded-2xl border border-neutral-300 bg-white p-4">
                    <div className="flex items-baseline justify-between gap-2">
                      <Link href={`/dashboard/stores/${storeId}/orders/${t.id}`} className="font-mono text-base font-bold underline-offset-4 hover:underline">{t.orderNumber}</Link>
                      <span className="text-xs text-neutral-600">came at {clock.format(new Date(t.placedAt))}</span>
                    </div>
                    <p className="text-sm font-semibold">{t.receiving}</p>
                    <ul className="space-y-2 border-y border-neutral-200 py-3">
                      {t.items.map((i) => (
                        <li key={i.id} className="text-sm">
                          <p className="text-base font-semibold">{i.quantity} × {i.name}{i.variant && `, ${i.variant}`}</p>
                          {i.chosen.map((c, n) => <p key={n} className="pl-6">{c.group}: {c.name}</p>)}
                          {i.note && <p className="mt-1 ml-6 bg-neutral-100 px-2 py-1 font-medium">“{i.note}”</p>}
                        </li>
                      ))}
                    </ul>
                    {t.note && <p className="text-sm">Note: {t.note}</p>}
                    <p className="text-sm">{t.customerName}, <a href={`tel:${t.phone}`} className="underline">{t.phone}</a>{t.toPay && <strong className="block">Collect the money</strong>}</p>
                    {canWrite && (
                      <div className="flex gap-2">
                        {t.column === "NEW" && step(t, "READY", "Ready")}
                        {t.column === "READY" && !t.pickup && step(t, "ON_THE_WAY", "Out for delivery")}
                        {(t.column === "ON_THE_WAY" || (t.column === "READY" && t.pickup)) && step(t, "DONE", t.pickup ? "Collected" : "Delivered")}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
