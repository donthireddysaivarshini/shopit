"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { bulkConfirmOrdersAction } from "@/lib/actions/order-actions";
import { formatPaise } from "@/lib/money";

export type OrderRow = { id: string; orderNumber: string; placedAt: string; source: string; customerName: string; customerPhone: string; pieces: number; totalInPaise: number; status: string; paymentStatus: string; fulfillmentStatus: string };
const words = (key: string) => key.charAt(0) + key.slice(1).toLowerCase().replace(/_/g, " ");

export function OrderTable({ storeId, orders, canConfirm }: { storeId: string; orders: OrderRow[]; canConfirm: boolean }) {
  const router = useRouter();
  const [chosen, setChosen] = useState<string[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const ids = chosen.filter((id) => orders.some((o) => o.id === id));
  return (
    <div className="space-y-3">
      <div className="flex min-h-10 flex-wrap items-center gap-4 text-sm">
        <label className="flex items-center gap-2"><input type="checkbox" checked={ids.length === orders.length} onChange={(e) => setChosen(e.target.checked ? orders.map((o) => o.id) : [])} /> Choose all on this page</label>
        {ids.length > 0 && (
          <>
            {canConfirm && <button type="button" disabled={pending} className="font-semibold underline disabled:opacity-50" onClick={() => start(async () => {
              const result = await bulkConfirmOrdersAction(storeId, ids);
              setMessage(result.error ?? result.message ?? null);
              setChosen([]);
              router.refresh();
            })}>Confirm {ids.length}</button>}
            <a href={`/dashboard/stores/${storeId}/orders/packing-slips?ids=${ids.join(",")}`} target="_blank" rel="noreferrer" className="font-semibold underline">Print {ids.length} packing slip{ids.length > 1 && "s"}</a>
          </>
        )}
        <p role="status">{message}</p>
      </div>
      <div className="overflow-x-auto rounded-xl border border-neutral-200 bg-white">
        <table className="w-full text-sm">
          <thead className="border-b border-neutral-200 bg-neutral-50 text-left text-neutral-600">
            <tr>{["", "Order", "Customer", "Items", "Total", "Payment", "Delivery", "Status"].map((h, i) => <th key={i} scope="col" className="px-4 py-3 font-medium">{h || <span className="sr-only">Choose</span>}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {orders.map((o) => (
              <tr key={o.id}>
                <td className="px-4 py-3"><input type="checkbox" aria-label={`Choose ${o.orderNumber}`} checked={ids.includes(o.id)} onChange={(e) => setChosen(e.target.checked ? [...ids, o.id] : ids.filter((id) => id !== o.id))} /></td>
                <td className="px-4 py-3"><Link href={`/dashboard/stores/${storeId}/orders/${o.id}`} prefetch={false} className="font-semibold underline underline-offset-4">{o.orderNumber}</Link><span className="block text-neutral-600">{o.placedAt}, {o.source}</span></td>
                <td className="px-4 py-3">{o.customerName}<span className="block text-neutral-600">{o.customerPhone}</span></td>
                <td className="px-4 py-3">{o.pieces}</td>
                <td className="px-4 py-3">{formatPaise(o.totalInPaise)}</td>
                <td className="px-4 py-3">{words(o.paymentStatus).replace("Cod", "Cash")}</td>
                <td className="px-4 py-3">{words(o.fulfillmentStatus).replace("Rto", "Coming back")}</td>
                <td className="px-4 py-3"><StatusBadge status={o.status} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
