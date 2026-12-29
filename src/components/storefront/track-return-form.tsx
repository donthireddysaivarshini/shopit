"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { requestOrderReturnAction } from "@/lib/actions/shipping-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function TrackReturnForm({
  subdomainParam,
  orderNumber,
  phone,
}: {
  subdomainParam: string;
  orderNumber: string;
  phone: string;
}) {
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <div className="space-y-2 border-t border-neutral-100 pt-3">
      <p className="text-xs font-semibold uppercase text-neutral-500">Request a return</p>
      <div className="flex gap-2">
        <Input
          aria-label="Return reason"
          placeholder="Reason for return (e.g. damaged / wrong size)"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
        <Button
          type="button"
          variant="secondary"
          disabled={pending || reason.trim().length < 3}
          onClick={() =>
            startTransition(async () => {
              const res = await requestOrderReturnAction(subdomainParam, orderNumber, phone, reason);
              setMsg({
                ok: res.ok,
                text: res.ok ? "Return request submitted!" : res.error ?? "Unable to submit return.",
              });
              if (res.ok) {
                setReason("");
                router.refresh();
              }
            })
          }
        >
          {pending ? "Submitting..." : "Request return"}
        </Button>
      </div>
      {msg && <p className={`text-xs font-medium ${msg.ok ? "text-neutral-900" : "text-neutral-900"}`}>{msg.text}</p>}
    </div>
  );
}
