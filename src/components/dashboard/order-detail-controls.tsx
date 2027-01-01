"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import { ChangeStatus, type StatusControl } from "@/components/dashboard/change-status";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { processOrderRefundAction, recordPaymentAction } from "@/lib/actions/integration-actions";
import { addOrderNoteAction, cancelOrderAction, confirmOrderAction, editOrderContactAction, issueInvoiceAction } from "@/lib/actions/order-actions";
import { createOrderShipmentAction, editParcelTrackingAction, refreshShipmentTrackingAction, updateShipmentStatusAction } from "@/lib/actions/shipping-actions";
import { DELIVERY_STATES } from "@/lib/gstin";
import { formatPaise } from "@/lib/money";
import { volumeGrams, type ParcelSize } from "@/lib/shipping/parcel";
import { itemsValue, type RefundableLine } from "@/lib/orders/refund-lines";
import { canTransitionShipmentStatus } from "@/lib/orders/states";

type OwnParcel = { courierName: string; trackingNumber: string; trackingUrl: string };
export type OrderControlsProps = {
  /** "now": the next step and the parcels. "more": everything that is needed now and then. */
  part: "now" | "more";
  storeId: string; orderId: string; canFulfill: boolean; canCancelRefund: boolean;
  /** What the state of the order allows now; the server checks it again. */
  can: { confirm: boolean; ship: boolean; cancel: boolean; edit: boolean; invoice: boolean };
  /** Pieces that are not packed yet. */
  toPack: { orderItemId: string; name: string; quantity: number }[];
  oneParcel: boolean;
  /** From the products; the merchant can correct it. */
  parcelSize: ParcelSize; needsEwayBill: boolean;
  parcels: { id: string; name: string; status: string; items: string; labelUrl: string | null; trackingUrl: string | null; /** The courier reports the steps. */ tracked: boolean; /** Amount to take at the door. */ cash: string | null; /** Sent by the store itself: these can be changed. */ own: OwnParcel | null }[];
  /** The one thing to do now. */
  next: { title: string; text: string };
  control: StatusControl;
  pickup: boolean;
  refund: { maxInPaise: number; byGateway: boolean; lines: (RefundableLine & { name: string })[] };
  openPayment: "COD" | "MANUAL" | null;
  paid: boolean;
  contact: Record<"customerName" | "customerEmail" | "customerPhone" | "addressLine" | "addressLine2" | "landmark" | "city" | "state" | "pincode", string>;
};

/** The usual way. The first possible one is the main button. */
const FORWARD_STEPS = [["PICKED_UP", "Handed over"], ["DELIVERED", "Delivered"], ["OUT_FOR_DELIVERY", "Out for delivery"]] as const;
const PROBLEM_STEPS = [["UNDELIVERED", "Delivery failed"], ["RTO_INITIATED", "Coming back"], ["RTO_DELIVERED", "Back in the shop"], ["LOST", "Lost"], ["CANCELLED", "Cancel parcel"]] as const;
const box = "mt-1 w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm";

const PARCEL_WORDS: Record<string, string> = { PENDING: "being booked", BOOKED: "packed", PICKED_UP: "handed over", IN_TRANSIT: "on the way", UNDELIVERED: "delivery failed", RTO_INITIATED: "coming back", RTO_DELIVERED: "back in the shop" };
/** Steps that cannot be taken back are asked for once more. */
const QUESTIONS: Partial<Record<string, string>> = {
  RTO_DELIVERED: "Is the parcel back in your shop? You can pack it again or cancel the order then.", LOST: "Mark the parcel as lost? This cannot be undone.", CANCELLED: "Cancel this parcel? The items wait for packing again.",
};

function TrackingFields({ id, value, onChange }: { id: string; value: OwnParcel; onChange: (value: OwnParcel) => void }) {
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <div><Label htmlFor={`${id}courier-name`}>Delivered by</Label><Input id={`${id}courier-name`} value={value.courierName} maxLength={80} placeholder="India Post" onChange={(e) => onChange({ ...value, courierName: e.target.value })} /></div>
      <div><Label htmlFor={`${id}tracking-number`}>Tracking number (optional)</Label><Input id={`${id}tracking-number`} value={value.trackingNumber} maxLength={60} onChange={(e) => onChange({ ...value, trackingNumber: e.target.value })} /></div>
      <div><Label htmlFor={`${id}tracking-url`}>Tracking link (optional)</Label><Input id={`${id}tracking-url`} type="url" value={value.trackingUrl} placeholder="https://" onChange={(e) => onChange({ ...value, trackingUrl: e.target.value })} /></div>
    </div>
  );
}

function Part({ title, children, open }: { title: string; children: ReactNode; open?: boolean }) {
  return (
    <details open={open} className="rounded-xl border border-neutral-200 bg-white p-5">
      <summary className="cursor-pointer text-sm font-bold text-neutral-900">{title}</summary>
      <div className="mt-4 space-y-4 text-sm">{children}</div>
    </details>
  );
}

export function OrderDetailControls({ part, storeId, orderId, canFulfill, canCancelRefund, can, toPack, oneParcel, parcelSize, needsEwayBill, parcels, refund, next, control, pickup, openPayment, paid, contact }: OrderControlsProps) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [answer, setAnswer] = useState<{ ok: boolean; text: string } | null>(null);
  const [note, setNote] = useState("");
  const [pieces, setPieces] = useState<Record<string, number>>({});
  const [method, setMethod] = useState<"COURIER" | "OWN">("OWN");
  const [own, setOwn] = useState<OwnParcel>({ courierName: pickup ? "Pickup" : "", trackingNumber: "", trackingUrl: "" });
  const [tracking, setTracking] = useState<({ id: string } & OwnParcel) | null>(null);
  const [size, setSize] = useState<ParcelSize>(parcelSize);
  const [cancel, setCancel] = useState({ reason: "", restock: true, refund: true });
  const [reference, setReference] = useState("");
  // Refund: pieces give an amount that can still be changed.
  const [back, setBack] = useState<Record<string, number>>({});
  const [amount, setAmount] = useState((refund.maxInPaise / 100).toFixed(2));
  const [reason, setReason] = useState("");
  const [manual, setManual] = useState(!refund.byGateway);
  // One key per refund: two clicks, or a lost answer, never send the money twice.
  const [refundKey, setRefundKey] = useState(() => crypto.randomUUID());

  const run = (work: () => Promise<{ ok: boolean; error?: string; message?: string }>, done = "Saved.", then?: () => void) =>
    start(async () => {
      setAnswer(null);
      const result = await work();
      setAnswer({ ok: result.ok, text: result.ok ? (result.message ?? done) : (result.error ?? result.message ?? "This did not work.") });
      if (result.ok) then?.();
      router.refresh();
    });
  const chosen = Object.entries(back).filter(([, q]) => q > 0).map(([orderItemId, quantity]) => ({ orderItemId, quantity }));
  const pickBack = (id: string, quantity: number) => {
    const next = { ...back, [id]: quantity };
    setBack(next);
    const value = itemsValue(refund.lines, Object.entries(next).filter(([, q]) => q > 0).map(([orderItemId, q]) => ({ orderItemId, quantity: q })));
    setAmount((Math.min(refund.maxInPaise, value || refund.maxInPaise) / 100).toFixed(2));
  };

  const stepOf = (p: OrderControlsProps["parcels"][number], steps: readonly (readonly [string, string])[]) => (canFulfill ? steps.filter(([to]) => (!p.tracked || to === "CANCELLED") && !(pickup && to === "OUT_FOR_DELIVERY") && canTransitionShipmentStatus(p.status, to)) : []);
  const move = (p: OrderControlsProps["parcels"][number], to: string) => {
    const question = to === "DELIVERED" ? `${pickup ? "Has the customer collected the order?" : "Has the parcel arrived?"}${p.cash ? ` This also records that ${p.cash} was paid in cash.` : ""} This cannot be undone.` : QUESTIONS[to];
    if (!question || confirm(question)) run(() => updateShipmentStatusAction(storeId, p.id, to), "Parcel updated.");
  };

  return (
    <div className="space-y-4">
      {part === "now" && <section aria-label="Next step" className="space-y-3 rounded-2xl border-2 border-neutral-900 bg-white p-5">
        <p className="text-xs font-medium text-neutral-600">Next step</p>
        <h2 className="text-lg font-bold text-neutral-900">{next.title}</h2>
        <p className="text-sm text-neutral-700">{next.text}</p>
        {control.steps.length > 0 && <div className="max-w-64"><p className="mb-1 text-xs font-medium text-neutral-600">Change status</p><ChangeStatus storeId={storeId} order={control} /></div>}
        {canFulfill && can.confirm && <Button type="button" disabled={pending} onClick={() => run(() => confirmOrderAction(storeId, orderId), "Order confirmed.")}>Confirm order</Button>}
      </section>}
      {answer && <p role={answer.ok ? "status" : "alert"} className="rounded-lg border-2 border-neutral-900 bg-white p-3 text-sm font-medium">{answer.text}</p>}

      {part === "now" && parcels.length > 0 && (
        <section className="rounded-xl border border-neutral-200 bg-white p-5">
          <h2 className="mb-3 text-sm font-bold">Parcels</h2>
          <ul className="space-y-4 text-sm">
            {parcels.map((p) => (
              <li key={p.id} className="space-y-2">
                <p><strong>{p.name}</strong>: {PARCEL_WORDS[p.status] ?? p.status.toLowerCase().replace(/_/g, " ")}<span className="block text-neutral-600">{p.items}</span></p>
                <p className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  {p.labelUrl && <a href={p.labelUrl} target="_blank" rel="noreferrer" className="underline">Print label</a>}
                  {p.trackingUrl && <a href={p.trackingUrl} target="_blank" rel="noreferrer" className="underline">Track</a>}
                  {stepOf(p, pickup ? [["DELIVERED", "Collected"]] : FORWARD_STEPS).map(([to, label], i) => <Button key={to} type="button" variant={i === 0 ? "primary" : "secondary"} className="px-4 py-2 text-sm" disabled={pending} onClick={() => move(p, to)}>{label}</Button>)}
                  {canFulfill && p.own && !pickup && ["BOOKED", "PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY", "UNDELIVERED"].includes(p.status) && <button type="button" className="min-h-9 underline" aria-expanded={tracking?.id === p.id} onClick={() => setTracking(tracking?.id === p.id ? null : { id: p.id, ...p.own! })}>Change tracking</button>}
                  {p.tracked && <button type="button" disabled={pending} className="underline disabled:opacity-50" onClick={() => run(() => refreshShipmentTrackingAction(storeId, p.id))}>Ask for news</button>}
                </p>
                {tracking?.id === p.id && (
                  <div className="space-y-3 rounded-lg bg-neutral-50 p-3">
                    <TrackingFields id="edit-" value={tracking} onChange={(value) => setTracking({ ...tracking, ...value })} />
                    <Button type="button" variant="secondary" disabled={pending} onClick={() => run(() => editParcelTrackingAction(storeId, p.id, { courierName: tracking.courierName, trackingNumber: tracking.trackingNumber, trackingUrl: tracking.trackingUrl }), "Tracking changed. The customer sees it in the order.", () => setTracking(null))}>Save tracking</Button>
                  </div>
                )}
                {stepOf(p, PROBLEM_STEPS).length > 0 && (
                  <details>
                    <summary className="cursor-pointer text-neutral-700">Something went wrong?</summary>
                    <p className="mt-2 flex flex-wrap gap-2">{stepOf(p, PROBLEM_STEPS).map(([to, label]) => <Button key={to} type="button" variant="secondary" className="px-3 py-1.5 text-sm" disabled={pending} onClick={() => move(p, to)}>{label}</Button>)}</p>
                  </details>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {part === "now" && canFulfill && can.ship && toPack.length > 0 && (
        <Part title={parcels.length > 0 ? "Pack the rest" : pickup ? "Ready to collect" : "Ship this order"} open>
          {!oneParcel && (
            <ul className="space-y-2">
              {toPack.map((i) => (
                <li key={i.orderItemId} className="flex items-center justify-between gap-4">
                  <span>{i.name}</span>
                  <Input type="number" min={0} max={i.quantity} aria-label={`Pieces of ${i.name} in this parcel`} style={{ width: "5rem" }} value={pieces[i.orderItemId] ?? i.quantity} onChange={(e) => setPieces({ ...pieces, [i.orderItemId]: Number(e.target.value) })} />
                </li>
              ))}
            </ul>
          )}
          {!pickup && <fieldset className="flex flex-wrap gap-5">
            <legend className="sr-only">Who sends it</legend>
            <label className="flex items-center gap-2"><input type="radio" name="ship-by" checked={method === "OWN"} onChange={() => setMethod("OWN")} /> I send it myself</label>
            <label className="flex items-center gap-2"><input type="radio" name="ship-by" checked={method === "COURIER"} onChange={() => setMethod("COURIER")} /> Book with my connected courier</label>
          </fieldset>}
          {needsEwayBill && <p role="note" className="border-l-2 border-neutral-900 pl-3">This order is worth ₹50,000 or more. Such a parcel needs an e-way bill before pickup. Make it on the government e-way bill website, or ask your accountant.</p>}
          {method === "COURIER" && (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {([["weightGrams", "Weight (g)"], ["length", "Length (cm)"], ["breadth", "Width (cm)"], ["height", "Height (cm)"]] as const).map(([key, label]) => (
                  <div key={key}><Label htmlFor={`parcel-${key}`}>{label}</Label><Input id={`parcel-${key}`} type="number" min={key === "weightGrams" ? 10 : 0.5} step={key === "weightGrams" ? 1 : 0.5} value={size[key]} onChange={(e) => setSize({ ...size, [key]: Number(e.target.value) })} /></div>
                ))}
              </div>
              {volumeGrams(size) > size.weightGrams && <p className="text-neutral-700">For its size the courier charges this parcel as {(volumeGrams(size) / 1000).toFixed(1)} kg. A smaller box is cheaper.</p>}
            </div>
          )}
          {method === "OWN" && !pickup && <TrackingFields id="" value={own} onChange={setOwn} />}
          <Button type="button" disabled={pending} onClick={() => run(() => createOrderShipmentAction(storeId, orderId, { ...(oneParcel ? {} : { items: toPack.map((i) => ({ orderItemId: i.orderItemId, quantity: pieces[i.orderItemId] ?? i.quantity })) }), ...(method === "OWN" ? { own } : { parcel: size }) }), pickup ? "Ready. Press \"Collected\" when the customer has it." : "Packed. Press \"Handed over\" when the parcel leaves.")}>{pending ? "Please wait..." : pickup ? "Ready to collect" : "Pack parcel"}</Button>
        </Part>
      )}

      {part === "more" && canFulfill && openPayment && (
        <Part title={openPayment === "COD" ? "Cash on delivery: not collected yet" : "Not paid yet"}>
          {openPayment === "MANUAL" && <div><Label htmlFor="pay-ref">Bank or UPI reference</Label><Input id="pay-ref" value={reference} maxLength={100} onChange={(e) => setReference(e.target.value)} /></div>}
          <Button type="button" variant="secondary" disabled={pending} onClick={() => confirm(openPayment === "COD" ? "Did you receive the cash for this order?" : "Did you receive the money for this order?") && run(() => recordPaymentAction(storeId, orderId, reference))}>{openPayment === "COD" ? "Mark cash collected" : "Record payment"}</Button>
        </Part>
      )}

      {part === "more" && canFulfill && can.invoice && <Button type="button" variant="secondary" disabled={pending} onClick={() => run(() => issueInvoiceAction(storeId, orderId))}>Issue invoice</Button>}

      {part === "more" && canCancelRefund && refund.maxInPaise > 0 && (
        <Part title="Refund">
          {refund.lines.length > 0 && (
            <ul className="space-y-2">
              {refund.lines.filter((l) => l.orderItemId && l.refundedInPaise < l.netInPaise).map((l) => (
                <li key={l.orderItemId} className="flex items-center justify-between gap-4">
                  <span>{l.name}<span className="block text-neutral-600">{formatPaise(l.netInPaise - l.refundedInPaise)} can go back</span></span>
                  <Input type="number" min={0} max={l.quantity} aria-label={`Pieces of ${l.name} to refund`} style={{ width: "5rem" }} value={back[l.orderItemId!] ?? 0} onChange={(e) => pickBack(l.orderItemId!, Math.min(l.quantity, Math.max(0, Math.floor(Number(e.target.value)))))} />
                </li>
              ))}
            </ul>
          )}
          <div className="grid gap-3 sm:grid-cols-3">
            <div><Label htmlFor="refund-rupees">Amount (₹)</Label><Input id="refund-rupees" type="number" min="1" step="0.01" max={(refund.maxInPaise / 100).toFixed(2)} value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
            <div className="sm:col-span-2"><Label htmlFor="refund-reason">Reason</Label><Input id="refund-reason" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} /></div>
          </div>
          {refund.byGateway && <label className="flex items-center gap-2"><input type="checkbox" checked={manual} onChange={(e) => setManual(e.target.checked)} /> I sent the money back myself, outside the payment provider</label>}
          {manual && <div><Label htmlFor="refund-reference">Bank or UPI reference</Label><Input id="refund-reference" value={reference} maxLength={100} onChange={(e) => setReference(e.target.value)} /></div>}
          <Button type="button" variant="secondary" disabled={pending} onClick={() => confirm(manual ? `Record that you sent back ₹${amount}?` : `Send ₹${amount} back to the customer now? This cannot be undone.`) && run(async () => {
            const res = await processOrderRefundAction(storeId, orderId, { amountInPaise: Math.round(Number(amount) * 100), reason, method: manual ? "MANUAL" : "GATEWAY", ...(manual ? { manualReference: reference } : {}), ...(chosen.length > 0 ? { items: chosen } : {}), key: refundKey });
            if (res.status) setRefundKey(crypto.randomUUID()); // answered: the next click is a new refund
            return res;
          })}>{manual ? "Record refund" : "Refund"}</Button>
        </Part>
      )}

      {part === "more" && canFulfill && can.edit && (
        <Part title="Change contact or address">
          <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => {
            e.preventDefault();
            const data = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
            run(() => editOrderContactAction(storeId, orderId, data));
          }}>
            {([["customerName", "Name", true], ["customerPhone", "Phone", true], ["customerEmail", "Email", true], ["addressLine", "House number and street", true], ["addressLine2", "Second line", false], ["landmark", "Landmark", false], ["city", "City", true], ["pincode", "Pincode", true]] as const).map(([name, label, required]) => (
              <div key={name}><Label htmlFor={`edit-${name}`}>{label}</Label><Input id={`edit-${name}`} name={name} defaultValue={contact[name]} required={required} /></div>
            ))}
            <div><Label htmlFor="edit-state">State</Label>
              <select id="edit-state" name="state" required defaultValue={contact.state} className={box}><option value="" disabled>Choose...</option>{DELIVERY_STATES.map((s) => <option key={s.code}>{s.name}</option>)}</select>
            </div>
            <div className="sm:col-span-2"><Button type="submit" variant="secondary" disabled={pending}>Save contact</Button></div>
          </form>
        </Part>
      )}

      {part === "more" && canFulfill && (
        <Part title="Add a note">
          <Input aria-label="Order note" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
          <p className="flex flex-wrap gap-3">
            <Button type="button" variant="secondary" disabled={pending || !note.trim()} onClick={() => run(() => addOrderNoteAction(storeId, orderId, note), "Note added.", () => setNote(""))}>Add for the team</Button>
            <Button type="button" variant="secondary" disabled={pending || !note.trim()} onClick={() => run(() => addOrderNoteAction(storeId, orderId, note, true), "Note added.", () => setNote(""))}>Add and show to the customer</Button>
          </p>
        </Part>
      )}

      {part === "more" && canCancelRefund && can.cancel && (
        <Part title="Cancel this order">
          <div><Label htmlFor="cancel-reason">Reason</Label><Input id="cancel-reason" value={cancel.reason} maxLength={300} onChange={(e) => setCancel({ ...cancel, reason: e.target.value })} /><p className="mt-1 text-neutral-600">The customer sees it.</p></div>
          <label className="flex items-center gap-2"><input type="checkbox" checked={cancel.restock} onChange={(e) => setCancel({ ...cancel, restock: e.target.checked })} /> Put the items back in stock</label>
          {paid && refund.byGateway && <label className="flex items-center gap-2"><input type="checkbox" checked={cancel.refund} onChange={(e) => setCancel({ ...cancel, refund: e.target.checked })} /> Send all the money back now</label>}
          <Button type="button" variant="secondary" disabled={pending || cancel.reason.trim().length < 3} onClick={() => confirm("Cancel this order? This cannot be undone.") && run(() => cancelOrderAction(storeId, orderId, { reason: cancel.reason, restock: cancel.restock, refund: cancel.refund ? "FULL" : "NONE" }))}>Cancel order</Button>
        </Part>
      )}
    </div>
  );
}
