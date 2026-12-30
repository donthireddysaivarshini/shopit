"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { collectReturnAction, markCodRemittedAction, refundReturnAction, resolveExchangeAction, updateReturnRequestAction } from "@/lib/actions/shipping-actions";
import { formatPaise } from "@/lib/money";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export type ReturnRow = {
  id: string; orderId: string; orderNumber: string; customerName: string; reason: string; note: string | null; status: string; isExchange: boolean; resolved: boolean; daysAfterDelivery: number | null;
  refundAmountInPaise: number; refundState: string | null; refundError: string | null; paidOnline: boolean; reverseAwb: string | null; photos: string[]; items: { orderItemId: string; name: string; quantity: number }[];
};

type RunReturn = (work: () => Promise<{ ok: boolean; error?: string; message?: string }>, done: string) => void;

/** One return with only the steps that are possible now. */
function ReturnCard({ storeId, r, canCollect, canAct, pending, run }: { storeId: string; r: ReturnRow; canCollect: boolean; canAct: boolean; pending: boolean; run: RunReturn }) {
  const [note, setNote] = useState("");
  const [damaged, setDamaged] = useState<Record<string, number>>({});
  const [amount, setAmount] = useState((r.refundAmountInPaise / 100).toFixed(2));
  const [reference, setReference] = useState("");
  const [manual, setManual] = useState(!r.paidOnline);
  const waits = r.refundState === "PENDING";
  const move = (to: "APPROVED" | "PICKUP_SCHEDULED" | "RECEIVED" | "REJECTED", done: string, more: object = {}) => run(() => updateReturnRequestAction(storeId, r.id, { to, ...(note.trim() ? { note } : {}), ...more }), done);
  return (
    <li className="space-y-3 rounded-xl border border-neutral-200 p-4 text-sm">
      <p className="flex flex-wrap items-center gap-3"><Link href={`/dashboard/stores/${storeId}/orders/${r.orderId}`} className="font-semibold underline underline-offset-4">{r.orderNumber}</Link><StatusBadge status={r.status} />{r.isExchange && <span>Exchange{r.resolved && ", done"}</span>}</p>
      <p>{r.customerName}: {r.reason}{r.note && `. "${r.note}"`}{r.daysAfterDelivery !== null && <span className="block text-neutral-600">Asked {r.daysAfterDelivery === 0 ? "on the day" : `${r.daysAfterDelivery} day(s) after the day`} of delivery</span>}</p>
      <ul>{r.items.map((i) => <li key={i.orderItemId}>{i.quantity} × {i.name}</li>)}</ul>
      {r.photos.length > 0 && (
        <p className="flex flex-wrap gap-2">
          {r.photos.map((url, i) => <a key={url} href={url} target="_blank" rel="noreferrer">{/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={url} alt={`Photo ${i + 1} from the customer`} className="size-20 rounded-lg object-cover" /></a>)}
        </p>
      )}
      {r.reverseAwb && <p>Return parcel {r.reverseAwb}</p>}
      {canAct && !r.resolved && ["REQUESTED", "APPROVED", "PICKUP_SCHEDULED"].includes(r.status) && (
        <div className="space-y-3">
          <label className="block">Message to the customer {r.status === "PICKUP_SCHEDULED" ? "(optional)" : "(needed to decline)"}<Input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="Please send it to our shop address." /></label>
          {r.status !== "REQUESTED" && (
            <fieldset className="space-y-2">
              <legend className="mb-1 font-semibold">When the items are here: how many are damaged?</legend>
              {r.items.map((i) => <label key={i.orderItemId} className="flex items-center justify-between gap-4">{i.name}<Input type="number" min={0} max={i.quantity} className="w-20" value={damaged[i.orderItemId] ?? 0} onChange={(e) => setDamaged({ ...damaged, [i.orderItemId]: Math.min(i.quantity, Math.max(0, Math.floor(Number(e.target.value)))) })} /></label>)}
              <p className="text-neutral-600">The others go back into stock.</p>
            </fieldset>
          )}
          <p className="flex flex-wrap gap-2">
            {r.status === "REQUESTED" && <Button type="button" disabled={pending} onClick={() => move("APPROVED", "Return approved.")}>Approve</Button>}
            {r.status === "APPROVED" && canCollect && <Button type="button" disabled={pending} onClick={() => run(() => collectReturnAction(storeId, r.id), "Pickup booked.")}>Let my courier collect it</Button>}
            {r.status === "APPROVED" && <Button type="button" variant="secondary" disabled={pending} onClick={() => move("PICKUP_SCHEDULED", "Pickup noted.")}>Pickup is arranged</Button>}
            {r.status !== "REQUESTED" && <Button type="button" disabled={pending} onClick={() => move("RECEIVED", "Items received.", { sellable: r.items.map((i) => ({ orderItemId: i.orderItemId, quantity: i.quantity - (damaged[i.orderItemId] ?? 0) })) })}>Items received</Button>}
            {r.status === "PICKUP_SCHEDULED" && <Button type="button" variant="secondary" disabled={pending} onClick={() => move("APPROVED", "Pickup failed. You can arrange a new one.")}>Pickup failed</Button>}
            {r.status !== "PICKUP_SCHEDULED" && <Button type="button" variant="secondary" disabled={pending || note.trim().length < 3} onClick={() => move("REJECTED", "Return declined.")}>Decline</Button>}
          </p>
        </div>
      )}
      {canAct && r.status === "RECEIVED" && !r.resolved && r.isExchange && (
        <p className="flex flex-wrap items-center gap-3"><Link href={`/dashboard/stores/${storeId}/orders/new`} className="underline">Make the new order with a full discount</Link><Button type="button" disabled={pending} onClick={() => run(() => resolveExchangeAction(storeId, r.id), "Exchange done.")}>Exchange is done</Button></p>
      )}
      {canAct && r.status === "RECEIVED" && !r.resolved && !r.isExchange && (waits ? <p role="status">The refund is on its way. We check it for you.</p> : (
        <div className="space-y-3">
          {r.refundState === "FAILED" && <p role="alert">The last refund failed. {r.refundError}</p>}
          <label className="block">Refund (₹)<Input type="number" min="1" step="0.01" className="w-36" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
          {r.paidOnline && <label className="flex items-center gap-2"><input type="checkbox" checked={manual} onChange={(e) => setManual(e.target.checked)} /> I sent the money back myself</label>}
          {manual && <label className="block">Bank or UPI reference<Input value={reference} maxLength={100} onChange={(e) => setReference(e.target.value)} /></label>}
          <p className="flex flex-wrap items-end gap-2">
            <Button type="button" disabled={pending} onClick={() => run(() => refundReturnAction(storeId, r.id, { amountInPaise: Math.round(Number(amount) * 100), ...(manual ? { manualReference: reference } : {}) }), "Refund done.")}>{manual ? "Record refund" : "Refund"}</Button>
          </p>
          <label className="block">Reason, if you decline after looking at the items<Input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} /></label>
          <Button type="button" variant="secondary" disabled={pending || note.trim().length < 3} onClick={() => move("REJECTED", "Return declined.")}>Decline</Button>
        </div>
      ))}
    </li>
  );
}

export type CodShipmentRow = {
  id: string;
  orderId: string;
  orderNumber: string;
  awbNumber: string;
  courierName: string;
  codAmountInPaise: number;
  codRemitted: boolean;
  codUtr: string | null;
  status: string;
};

export function ReturnsAndCodManager({
  storeId,
  returns,
  codShipments,
  canFulfill,
  canCancelRefund,
  canCollect,
}: {
  storeId: string;
  returns: ReturnRow[];
  codShipments: CodShipmentRow[];
  canFulfill: boolean;
  canCancelRefund: boolean;
  canCollect: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [utrById, setUtrById] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<string | null>(null);

  const pendingCodTotal = codShipments
    .filter((s) => !s.codRemitted)
    .reduce((sum, s) => sum + s.codAmountInPaise, 0);
  const remittedCodTotal = codShipments
    .filter((s) => s.codRemitted)
    .reduce((sum, s) => sum + s.codAmountInPaise, 0);

  return (
    <div className="space-y-8">
      {feedback && (
        <div role="status" className="rounded-xl border-2 border-neutral-900 bg-white px-4 py-2.5 text-sm font-medium text-neutral-900">
          {feedback}
        </div>
      )}

      {/* Returns Queue */}
      <section className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-lift">
        <h2 className="mb-4 text-lg font-bold text-neutral-900">Return requests</h2>
        {returns.length === 0 ? (
          <p className="text-sm text-neutral-500">No return requests yet.</p>
        ) : (
          <ul className="space-y-3">
            {returns.map((r) => <ReturnCard key={`${r.id}-${r.status}-${r.refundState}`} storeId={storeId} r={r} canCollect={canCollect} canAct={canCancelRefund} pending={pending} run={(work, done) => startTransition(async () => {
              const result = await work();
              setFeedback(result.ok ? (result.message ?? done) : (result.error ?? "This did not work."));
              router.refresh();
            })} />)}
          </ul>
        )}
      </section>

      {/* COD Remittance */}
      <section className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-lift">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-neutral-900">COD remittance</h2>
          <div className="flex gap-4 text-xs font-semibold">
            <span className="text-neutral-900">Pending COD: {formatPaise(pendingCodTotal)}</span>
            <span className="text-neutral-900">Remitted COD: {formatPaise(remittedCodTotal)}</span>
          </div>
        </div>
        {codShipments.length === 0 ? (
          <p className="text-sm text-neutral-500">No COD shipments yet.</p>
        ) : (
          <div className="space-y-3">
            {codShipments.map((s) => (
              <div key={s.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-neutral-200 p-4 text-sm">
                <div>
                  <p className="font-mono text-xs font-bold">
                    {s.orderNumber} · {s.awbNumber} ({s.courierName})
                  </p>
                  <p className="text-xs text-neutral-600">
                    COD Amount: {formatPaise(s.codAmountInPaise)} ·{" "}
                    {s.codRemitted ? `Remitted (UTR: ${s.codUtr})` : "Awaiting courier remittance"}
                  </p>
                </div>
                {!s.codRemitted && canFulfill && (
                  <div className="flex items-center gap-2">
                    <Input
                      placeholder="Bank UTR"
                      value={utrById[s.id] ?? ""}
                      onChange={(e) => setUtrById((prev) => ({ ...prev, [s.id]: e.target.value }))}
                      className="w-36"
                    />
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={pending || !(utrById[s.id] ?? "").trim()}
                      onClick={() =>
                        startTransition(async () => {
                          const res = await markCodRemittedAction(storeId, s.id, utrById[s.id] ?? "");
                          setFeedback(res.ok ? "COD marked remitted." : res.error ?? "Failed");
                          router.refresh();
                        })
                      }
                    >
                      Mark remitted
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
