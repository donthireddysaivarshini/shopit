"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { changeOrderStatusAction } from "@/lib/actions/order-actions";
import { stepWords, type OrderStep } from "@/lib/orders/states";

export type StatusControl = {
  orderId: string; orderNumber: string;
  /** The status now, in words. */
  current: string;
  steps: OrderStep[]; pickup: boolean;
  /** Cash that is still to be taken. */
  cash: string | null;
  /** Paid through a provider, so that a cancelled order can be paid back at once. */
  refundable: boolean;
};

const ABOUT: Record<OrderStep, string> = {
  CONFIRMED: "You accept the order. The customer is told.",
  PROCESSING: "You are preparing the items. The customer sees it in the order.",
  PACKED: "All items go into one parcel that you send yourself. Stock, invoice and history follow by themselves.",
  SHIPPED: "The parcel has left your shop.",
  DELIVERED: "The customer has the order. This cannot be undone.",
  CANCELLED: "This cannot be undone. The customer sees the reason.",
};

/** The list shows only what is possible now; the server checks it again. Nothing changes before "Save". */
export function ChangeStatus({ storeId, order }: { storeId: string; order: StatusControl }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [to, setTo] = useState<OrderStep | null>(null);
  const [own, setOwn] = useState({ courierName: "", trackingNumber: "", trackingUrl: "" });
  const [reason, setReason] = useState("");
  const [restock, setRestock] = useState(true);
  const [refund, setRefund] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const words = stepWords(order.pickup);
  const close = () => {
    setTo(null);
    setError(null);
  };
  const parcel = !order.pickup && (to === "PACKED" || (to === "SHIPPED" && order.current !== words.PACKED));

  if (order.steps.length === 0) return <span className="text-sm font-medium">{order.current}</span>;
  return (
    <>
      <select
        aria-label={`Change status of ${order.orderNumber}`} value="" disabled={pending}
        className="min-h-10 w-full min-w-36 rounded-lg border border-neutral-300 bg-white px-2.5 text-sm font-medium text-neutral-900"
        onChange={(e) => {
          setDone(null);
          setTo(e.target.value as OrderStep);
        }}
      >
        <option value="">{order.current}</option>
        <optgroup label="Change to">{order.steps.map((s) => <option key={s} value={s}>{words[s]}</option>)}</optgroup>
      </select>
      {done && <p role="status" className="mt-1 text-xs text-neutral-700">{done}</p>}
      {to && (
        <Modal open onClose={close} title={`${order.orderNumber}: ${order.current} → ${words[to]}`}>
          <form
            className="space-y-4 text-left text-sm"
            onSubmit={(e) => {
              e.preventDefault();
              start(async () => {
                setError(null);
                const result = await changeOrderStatusAction(storeId, order.orderId, {
                  to, seen: order.current,
                  ...(parcel && own.courierName.trim() ? { own } : {}),
                  ...(to === "CANCELLED" ? { cancel: { reason, restock, refund: refund && order.refundable ? "FULL" : "NONE" } } : {}),
                }).catch(() => ({ ok: false, error: "Not saved. Check your connection and try again.", message: undefined }));
                if (result.ok) {
                  close();
                  setDone(result.message ?? "Saved.");
                } else setError(result.error ?? "Not saved.");
                router.refresh();
              });
            }}
          >
            <p>{ABOUT[to]}{to === "DELIVERED" && order.cash && <strong> This also records that {order.cash} was paid in cash.</strong>}</p>
            {parcel && (
              <div className="space-y-3">
                <div><Label htmlFor="step-courier">Delivered by</Label><Input id="step-courier" value={own.courierName} maxLength={80} placeholder="Own delivery" onChange={(e) => setOwn({ ...own, courierName: e.target.value })} /></div>
                <div><Label htmlFor="step-number">Tracking number (optional)</Label><Input id="step-number" value={own.trackingNumber} maxLength={60} onChange={(e) => setOwn({ ...own, trackingNumber: e.target.value })} /></div>
                <div><Label htmlFor="step-url">Tracking link (optional)</Label><Input id="step-url" type="url" value={own.trackingUrl} placeholder="https://" onChange={(e) => setOwn({ ...own, trackingUrl: e.target.value })} /></div>
              </div>
            )}
            {to === "CANCELLED" && (
              <div className="space-y-3">
                <div><Label htmlFor="step-reason">Reason</Label><Input id="step-reason" required minLength={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></div>
                <label className="flex items-center gap-2"><input type="checkbox" checked={restock} onChange={(e) => setRestock(e.target.checked)} /> Put the items back in stock</label>
                {order.refundable && <label className="flex items-center gap-2"><input type="checkbox" checked={refund} onChange={(e) => setRefund(e.target.checked)} /> Send all the money back now</label>}
              </div>
            )}
            {error && <p role="alert" className="font-medium text-red-800">{error}</p>}
            <p className="flex gap-3"><Button type="submit" disabled={pending}>{pending ? "Saving..." : to === "CANCELLED" ? "Cancel the order" : "Save status"}</Button><Button type="button" variant="secondary" onClick={close}>Close</Button></p>
          </form>
        </Modal>
      )}
    </>
  );
}
