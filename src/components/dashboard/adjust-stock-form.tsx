"use client";

import { useActionState } from "react";
import { adjustStockAction, type AdjustStockState } from "@/lib/actions/inventory-actions";
import { Button } from "@/components/ui/button";

const fieldClasses = "rounded-lg border border-neutral-300 bg-white px-2 py-1.5 text-sm";
const initialState: AdjustStockState = { error: null };

export function AdjustStockForm({
  storeId,
  productId,
  variantId,
  label,
}: {
  storeId: string;
  productId: string;
  variantId: string | null;
  label: string;
}) {
  const [state, formAction, pending] = useActionState(adjustStockAction.bind(null, storeId), initialState);
  return (
    <form action={formAction} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="productId" value={productId} />
      <input type="hidden" name="variantId" value={variantId ?? ""} />
      <input
        name="delta"
        type="number"
        step="1"
        required
        placeholder="+10 or -2"
        aria-label={`Change stock of ${label} by`}
        className={`${fieldClasses} w-28`}
      />
      <select name="reason" aria-label="Reason" defaultValue="MANUAL_ADJUSTMENT" className={fieldClasses}>
        <option value="MANUAL_ADJUSTMENT">New stock or count</option>
        <option value="DAMAGE">Damaged or lost</option>
        <option value="CORRECTION">Correct a mistake</option>
      </select>
      <input name="note" maxLength={200} placeholder="Note (optional)" aria-label="Note" className={`${fieldClasses} w-40`} />
      <Button type="submit" variant="secondary" disabled={pending} className="px-3 py-1.5 text-xs">
        {pending ? "Saving..." : "Apply"}
      </Button>
      <span role="status" className="text-xs text-neutral-700">
        {state.error ?? (state.balanceAfter !== undefined ? `Stock is now ${state.balanceAfter}` : "")}
      </span>
    </form>
  );
}
