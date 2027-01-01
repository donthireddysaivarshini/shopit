"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { answerProblemReportAction } from "@/lib/actions/shipping-actions";

export type ProblemRow = { id: string; orderId: string; orderNumber: string; customerName: string; when: string; kind: string; note: string | null; status: string; resolution: string | null; merchantNote: string | null; items: string[]; photos: string[] };
const STATUS: Record<string, string> = { OPEN: "Waiting for your answer", ACCEPTED: "Accepted, not solved yet", REJECTED: "Declined", RESOLVED: "Solved" };

function Report({ storeId, r, canAct, resolutions }: { storeId: string; r: ProblemRow; canAct: boolean; resolutions: Record<string, string> }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [note, setNote] = useState("");
  const [resolution, setResolution] = useState("");
  const [answer, setAnswer] = useState<string | null>(null);
  const send = (input: Parameters<typeof answerProblemReportAction>[2]) => start(async () => {
    const result = await answerProblemReportAction(storeId, r.id, input);
    setAnswer(result.ok ? null : (result.error ?? "Not saved."));
    if (result.ok) setNote("");
    router.refresh();
  });
  return (
    <li aria-label={`Report for ${r.orderNumber}`} className="space-y-3 rounded-xl border border-neutral-200 bg-white p-4 text-sm">
      <p className="flex flex-wrap items-center gap-x-3"><Link href={`/dashboard/stores/${storeId}/orders/${r.orderId}`} prefetch={false} className="font-semibold underline underline-offset-4">{r.orderNumber}</Link><strong>{r.kind}</strong><span className="text-neutral-600">{r.customerName}, {r.when}</span></p>
      <p>{STATUS[r.status] ?? r.status}{r.resolution && `: ${r.resolution.toLowerCase()}`}{r.merchantNote && <span className="block text-neutral-700">You wrote: {r.merchantNote}</span>}</p>
      <ul>{r.items.map((i) => <li key={i}>{i}</li>)}</ul>
      {r.note && <p>“{r.note}”</p>}
      {r.photos.length > 0 && (
        <p className="flex flex-wrap gap-2">
          {r.photos.map((url, i) => <a key={url} href={url} target="_blank" rel="noreferrer">{/* eslint-disable-next-line @next/next/no-img-element -- photos come from any configured CDN host */}
            <img src={url} alt={`Photo ${i + 1} from the customer`} className="size-24 rounded-lg object-cover" /></a>)}
        </p>
      )}
      {canAct && ["OPEN", "ACCEPTED"].includes(r.status) && (
        <div className="space-y-3 border-t border-neutral-100 pt-3">
          <label className="block">Message to the customer (needed to decline)<Input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} /></label>
          {r.status === "ACCEPTED" && (
            <label className="block">How was it solved?
              <select value={resolution} onChange={(e) => setResolution(e.target.value)} className="mt-1 block min-h-10 w-full max-w-sm rounded-lg border border-neutral-300 bg-white px-2">
                <option value="">Choose...</option>
                {Object.entries(resolutions).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
              </select>
              <span className="mt-1 block text-xs text-neutral-600">A refund is made in the order. Here you only write down what happened.</span>
            </label>
          )}
          <p className="flex flex-wrap gap-2">
            {r.status === "OPEN" && <Button type="button" disabled={pending} onClick={() => send({ to: "ACCEPTED", note })}>Accept the report</Button>}
            {r.status === "ACCEPTED" && <Button type="button" disabled={pending || !resolution} onClick={() => send({ to: "RESOLVED", note, resolution: resolution as "REPLACEMENT" })}>Mark as solved</Button>}
            <Button type="button" variant="secondary" disabled={pending || note.trim().length < 3} onClick={() => send({ to: "REJECTED", note })}>Decline</Button>
          </p>
        </div>
      )}
      {answer && <p role="alert" className="font-medium">{answer}</p>}
    </li>
  );
}

/** Damaged, faulty or wrong items. Apart from returns: no stock and no money moves here (ADR-047). */
export function ProblemReports({ storeId, reports, canAct, resolutions }: { storeId: string; reports: ProblemRow[]; canAct: boolean; resolutions: Record<string, string> }) {
  return (
    <section aria-label="Damaged or wrong items" className="space-y-3">
      <div>
        <h2 className="text-lg font-bold text-neutral-900">Damaged or wrong items</h2>
        <p className="text-sm text-neutral-600">Customers can report these also when you take no returns.</p>
      </div>
      {reports.length === 0 ? <p className="rounded-xl border border-dashed border-neutral-300 p-6 text-sm text-neutral-600">No reports.</p> : <ul className="space-y-3">{reports.map((r) => <Report key={`${r.id}-${r.status}`} storeId={storeId} r={r} canAct={canAct} resolutions={resolutions} />)}</ul>}
    </section>
  );
}
