"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { addOrderNoteAction, updateOrderStatusV2Action } from "@/lib/actions/order-actions";
import { markCodCollectedAction, processOrderRefundAction } from "@/lib/actions/integration-actions";
import { createOrderShipmentAction } from "@/lib/actions/shipping-actions";
import { ALLOWED_ORDER_TRANSITIONS, type OrderStatusKey } from "@/lib/orders";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";

export function OrderDetailControls({
  storeId,
  orderId,
  currentStatus,
  courierName: initialCourier,
  trackingNumber: initialTracking,
  canFulfill,
  canCancelRefund,
  maxRefundablePaise,
  refundByGateway,
  codOpen,
  waitsForPayment,
}: {
  storeId: string;
  orderId: string;
  currentStatus: string;
  courierName: string;
  trackingNumber: string;
  canFulfill: boolean;
  canCancelRefund: boolean;
  maxRefundablePaise: number;
  refundByGateway: boolean;
  codOpen: boolean;
  waitsForPayment: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{ error?: string; ok?: string } | null>(null);
  const [courierName, setCourierName] = useState(initialCourier);
  const [trackingNumber, setTrackingNumber] = useState(initialTracking);
  const [note, setNote] = useState("");
  const [refundRupees, setRefundRupees] = useState(
    maxRefundablePaise > 0 ? (maxRefundablePaise / 100).toFixed(2) : ""
  );
  const [refundReason, setRefundReason] = useState("Customer request");
  const [manual, setManual] = useState(!refundByGateway);
  const [reference, setReference] = useState("");
  // One key per refund: two clicks, or a lost answer, never send the money twice.
  const [refundKey, setRefundKey] = useState(() => crypto.randomUUID());

  const allowedTransitions = (ALLOWED_ORDER_TRANSITIONS[currentStatus as OrderStatusKey] ?? []).filter((s) => {
    if (waitsForPayment && s === "CONFIRMED") return false;
    if (s === "CANCELLED" || s === "REFUNDED" || s === "RETURNED") return canCancelRefund;
    return canFulfill;
  });

  function runTransition(nextStatus: OrderStatusKey) {
    setFeedback(null);
    startTransition(async () => {
      const res = await updateOrderStatusV2Action(storeId, orderId, nextStatus, {
        courierName,
        trackingNumber,
      });
      if (!res.ok) setFeedback({ error: res.error });
      else {
        setFeedback({ ok: `Order moved to ${nextStatus.replace(/_/g, " ")}.` });
        router.refresh();
      }
    });
  }

  return (
    <div className="space-y-5">
      {canFulfill && !initialTracking && !["CANCELLED", "FAILED", "REFUNDED"].includes(currentStatus) && (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-neutral-200 bg-white p-5 shadow-lift">
          <div>
            <h2 className="text-sm font-bold text-neutral-900">1-Click Ship</h2>
            <p className="text-xs text-neutral-500">Generate AWB and shipping label with your configured courier.</p>
          </div>
          <Button
            type="button"
            disabled={pending}
            onClick={() => {
              setFeedback(null);
              startTransition(async () => {
                const res = await createOrderShipmentAction(storeId, orderId);
                if (!res.ok) setFeedback({ error: res.error });
                else {
                  setFeedback({ ok: `Shipment created! AWB: ${res.awbNumber}` });
                  router.refresh();
                }
              });
            }}
          >
            {pending ? "Creating shipment..." : "Ship order (1-click)"}
          </Button>
        </section>
      )}
      {initialTracking && (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-neutral-200 bg-white p-5 shadow-lift">
          <div>
            <h2 className="text-sm font-bold text-neutral-900">Shipping label</h2>
            <p className="text-xs text-neutral-500">
              {initialCourier} · AWB <span className="font-mono">{initialTracking}</span>
            </p>
          </div>
          <a
            href={`/api/stores/${storeId}/shipments/label?awb=${encodeURIComponent(initialTracking)}`}
            target="_blank"
            rel="noreferrer"
            className="rounded-xl border border-neutral-300 bg-white px-3.5 py-2 text-xs font-semibold text-neutral-700 hover:bg-neutral-50"
          >
            Print label
          </a>
        </section>
      )}
      {allowedTransitions.length > 0 && (
        <section className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-lift">
          <h2 className="mb-3 text-sm font-bold text-neutral-900">Update order status</h2>
          {canFulfill && (
            <div className="mb-4 grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="courier-name">Courier name</Label>
                <Input
                  id="courier-name"
                  value={courierName}
                  onChange={(e) => setCourierName(e.target.value)}
                  placeholder="Delhivery / Shiprocket"
                />
              </div>
              <div>
                <Label htmlFor="tracking-number">Tracking / AWB number</Label>
                <Input
                  id="tracking-number"
                  value={trackingNumber}
                  onChange={(e) => setTrackingNumber(e.target.value)}
                  placeholder="AWB123456789"
                />
              </div>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {allowedTransitions.map((next) => (
              <Button
                key={next}
                type="button"
                variant={next === "CANCELLED" ? "secondary" : "primary"}
                disabled={pending}
                onClick={() => runTransition(next)}
              >
                Mark {next.replace(/_/g, " ")}
              </Button>
            ))}
          </div>
        </section>
      )}

      {canFulfill && codOpen && (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-neutral-200 bg-white p-5">
          <p className="text-sm">Cash on delivery: not collected yet.</p>
          <Button type="button" variant="secondary" disabled={pending} onClick={() => startTransition(async () => {
            const res = await markCodCollectedAction(storeId, orderId);
            setFeedback(res.ok ? { ok: res.message } : { error: res.message });
            router.refresh();
          })}>Mark cash collected</Button>
        </section>
      )}

      {canCancelRefund && maxRefundablePaise > 0 && (
        <section className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-lift">
          <h2 className="mb-3 text-sm font-bold text-neutral-900">Issue refund</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <Label htmlFor="refund-rupees">Amount (₹)</Label>
              <Input
                id="refund-rupees"
                type="number"
                min="1"
                step="0.01"
                max={(maxRefundablePaise / 100).toFixed(2)}
                value={refundRupees}
                onChange={(e) => setRefundRupees(e.target.value)}
              />
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="refund-reason">Reason</Label>
              <Input id="refund-reason" value={refundReason} onChange={(e) => setRefundReason(e.target.value)} />
            </div>
          </div>
          <div className="mt-3 space-y-3 text-sm">
            {refundByGateway && <label className="flex items-center gap-2"><input type="checkbox" checked={manual} onChange={(e) => setManual(e.target.checked)} /> I sent the money back myself, outside the payment provider</label>}
            {manual && (
              <div>
                <Label htmlFor="refund-reference">Bank or UPI reference</Label>
                <Input id="refund-reference" value={reference} maxLength={100} onChange={(e) => setReference(e.target.value)} />
              </div>
            )}
          </div>
          <Button
            type="button"
            variant="secondary"
            className="mt-3"
            disabled={pending}
            onClick={() => {
              setFeedback(null);
              startTransition(async () => {
                const res = await processOrderRefundAction(storeId, orderId, {
                  amountInPaise: Math.round(Number(refundRupees) * 100), reason: refundReason, method: manual ? "MANUAL" : "GATEWAY", ...(manual ? { manualReference: reference } : {}), key: refundKey,
                });
                setFeedback(res.ok ? { ok: res.message } : { error: res.message });
                if (res.status) setRefundKey(crypto.randomUUID()); // answered: the next click is a new refund
                router.refresh();
              });
            }}
          >
            {manual ? "Record refund" : "Refund"}
          </Button>
        </section>
      )}

      {canFulfill && (
        <section className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-lift">
          <h2 className="mb-3 text-sm font-bold text-neutral-900">Internal note</h2>
          <div className="flex gap-2">
            <Input
              aria-label="Order note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Add an internal update..."
            />
            <Button
              type="button"
              variant="secondary"
              disabled={pending || !note.trim()}
              onClick={() => {
                setFeedback(null);
                startTransition(async () => {
                  const res = await addOrderNoteAction(storeId, orderId, note);
                  if (!res.ok) setFeedback({ error: res.error });
                  else {
                    setNote("");
                    setFeedback({ ok: "Note added to timeline." });
                    router.refresh();
                  }
                });
              }}
            >
              Add note
            </Button>
          </div>
        </section>
      )}

      {feedback?.error && <p className="text-sm font-medium text-neutral-900">{feedback.error}</p>}
      {feedback?.ok && <p className="text-sm font-medium text-neutral-900">{feedback.ok}</p>}
    </div>
  );
}
