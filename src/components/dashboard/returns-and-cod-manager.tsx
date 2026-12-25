"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { markCodRemittedAction, updateReturnRequestAction } from "@/lib/actions/shipping-actions";
import { formatPaise } from "@/lib/money";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export type ReturnRow = {
  id: string;
  orderId: string;
  orderNumber: string;
  customerPhone: string;
  reason: string;
  status: string;
  refundAmountInPaise: number;
  reverseAwb: string | null;
  createdAt: string;
};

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
}: {
  storeId: string;
  returns: ReturnRow[];
  codShipments: CodShipmentRow[];
  canFulfill: boolean;
  canCancelRefund: boolean;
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
        <div className="rounded-xl border border-neutral-200 bg-white px-4 py-2.5 text-sm font-medium text-neutral-800">
          {feedback}
        </div>
      )}

      {/* Returns Queue */}
      <section className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-lift">
        <h2 className="mb-4 text-lg font-bold text-neutral-900">Return requests</h2>
        {returns.length === 0 ? (
          <p className="text-sm text-neutral-500">No return requests yet.</p>
        ) : (
          <div className="space-y-3">
            {returns.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-neutral-200 p-4 text-sm">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-semibold">{r.orderNumber}</span>
                    <StatusBadge status={r.status} />
                  </div>
                  <p className="mt-1 text-xs text-neutral-600">
                    Reason: {r.reason} · Refund: {formatPaise(r.refundAmountInPaise)}
                    {r.reverseAwb ? ` · Reverse AWB: ${r.reverseAwb}` : ""}
                  </p>
                </div>
                {canCancelRefund && (
                  <div className="flex flex-wrap gap-2">
                    {r.status === "REQUESTED" && (
                      <>
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={pending}
                          onClick={() =>
                            startTransition(async () => {
                              const res = await updateReturnRequestAction(storeId, r.id, "APPROVED");
                              setFeedback(res.ok ? "Return approved." : res.error ?? "Failed");
                              router.refresh();
                            })
                          }
                        >
                          Approve
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={pending}
                          onClick={() =>
                            startTransition(async () => {
                              const res = await updateReturnRequestAction(storeId, r.id, "REJECTED");
                              setFeedback(res.ok ? "Return rejected." : res.error ?? "Failed");
                              router.refresh();
                            })
                          }
                        >
                          Reject
                        </Button>
                      </>
                    )}
                    {r.status === "APPROVED" && (
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={pending}
                        onClick={() =>
                          startTransition(async () => {
                            const res = await updateReturnRequestAction(storeId, r.id, "PICKUP_SCHEDULED");
                            setFeedback(res.ok ? "Reverse pickup scheduled." : res.error ?? "Failed");
                            router.refresh();
                          })
                        }
                      >
                        Schedule reverse pickup
                      </Button>
                    )}
                    {(r.status === "PICKUP_SCHEDULED" || r.status === "RECEIVED") && (
                      <Button
                        type="button"
                        disabled={pending}
                        onClick={() =>
                          startTransition(async () => {
                            const res = await updateReturnRequestAction(storeId, r.id, "REFUNDED");
                            setFeedback(res.ok ? "Return refunded & restocked." : res.error ?? "Failed");
                            router.refresh();
                          })
                        }
                      >
                        Mark received &amp; refund
                      </Button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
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
