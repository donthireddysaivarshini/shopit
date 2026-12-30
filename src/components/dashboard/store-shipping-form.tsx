"use client";

import { useActionState } from "react";
import { updateStoreShippingSettingsAction, type FormState } from "@/lib/actions/store-actions";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";

const initialState: FormState & { success?: string } = { error: null };

export function StoreShippingForm({
  storeId,
  freeShippingThresholdInPaise,
  flatShippingInPaise,
}: {
  storeId: string;
  freeShippingThresholdInPaise: number;
  flatShippingInPaise: number;
}) {
  const [state, formAction, pending] = useActionState(
    updateStoreShippingSettingsAction.bind(null, storeId),
    initialState
  );

  return (
    <form action={formAction} className="grid max-w-md gap-4 sm:grid-cols-2">
      <div>
        <Label htmlFor="freeShippingThresholdRupees">Free shipping from (₹, 0 = never)</Label>
        <Input
          id="freeShippingThresholdRupees"
          name="freeShippingThresholdRupees"
          type="number"
          min="0"
          step="1"
          defaultValue={Math.round(freeShippingThresholdInPaise / 100)}
          required
        />
      </div>
      <div>
        <Label htmlFor="flatShippingRupees">Flat shipping charge (₹)</Label>
        <Input
          id="flatShippingRupees"
          name="flatShippingRupees"
          type="number"
          min="0"
          step="1"
          defaultValue={Math.round(flatShippingInPaise / 100)}
          required
        />
      </div>
      <div className="sm:col-span-2 flex items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving..." : "Save shipping"}
        </Button>
        {(state.error || state.success) && <p role={state.error ? "alert" : "status"} className="text-sm text-neutral-900">{state.error ?? state.success}</p>}
      </div>
    </form>
  );
}
