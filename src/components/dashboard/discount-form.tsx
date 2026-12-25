"use client";

import { useActionState, useState } from "react";
import { createDiscountAction, type FormState } from "@/lib/actions/discount-actions";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";

const initialState: FormState = { error: null };
const selectClasses =
  "w-full rounded-xl border border-neutral-300 px-3 py-2.5 text-sm text-neutral-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30";

export function DiscountForm({ storeId }: { storeId: string }) {
  const boundAction = createDiscountAction.bind(null, storeId);
  const [state, formAction, pending] = useActionState(boundAction, initialState);
  const [type, setType] = useState<"PERCENT" | "FIXED">("PERCENT");

  return (
    <form action={formAction} className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-5 shadow-lift">
      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <Label htmlFor="code">Code</Label>
          <Input id="code" name="code" placeholder="WELCOME10" required className="uppercase" />
        </div>
        <div>
          <Label htmlFor="type">Type</Label>
          <select
            id="type"
            name="type"
            value={type}
            onChange={(e) => setType(e.target.value as "PERCENT" | "FIXED")}
            className={selectClasses}
          >
            <option value="PERCENT">Percent off</option>
            <option value="FIXED">Fixed amount off</option>
          </select>
        </div>
        <div>
          <Label htmlFor="value">{type === "PERCENT" ? "Percent (1-100)" : "Amount (₹)"}</Label>
          <Input id="value" name="value" type="number" min="1" step={type === "PERCENT" ? "1" : "0.01"} required />
        </div>
      </div>
      <div>
        <Label htmlFor="expiresAt">Expires (optional)</Label>
        <Input id="expiresAt" name="expiresAt" type="date" />
      </div>
      {state.error && <p className="text-sm text-neutral-900">{state.error}</p>}
      <Button type="submit" disabled={pending}>
        {pending ? "Creating..." : "Create discount"}
      </Button>
    </form>
  );
}
