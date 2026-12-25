"use client";

import { useActionState } from "react";
import { updateTaxSettingsAction, type TaxFormState } from "@/lib/actions/tax-actions";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";

const initialState: TaxFormState = { error: null, success: null };

export function TaxSettingsForm({
  storeId,
  initial,
}: {
  storeId: string;
  initial: {
    gstin: string;
    legalName: string;
    stateCode: string;
    isCompositionScheme: boolean;
    pricesIncludeTax: boolean;
    invoicePrefix: string;
    creditNotePrefix: string;
  };
}) {
  const [state, formAction, pending] = useActionState(updateTaxSettingsAction.bind(null, storeId), initialState);

  return (
    <form action={formAction} className="grid max-w-xl gap-4 sm:grid-cols-2">
      <div>
        <Label htmlFor="tax-gstin">GSTIN (optional)</Label>
        <Input id="tax-gstin" name="gstin" defaultValue={initial.gstin} placeholder="29AAACP1234A1Z5" className="uppercase" />
      </div>
      <div>
        <Label htmlFor="tax-legal">Legal business name</Label>
        <Input id="tax-legal" name="legalName" defaultValue={initial.legalName} />
      </div>
      <div>
        <Label htmlFor="tax-state">State code</Label>
        <Input id="tax-state" name="stateCode" defaultValue={initial.stateCode} placeholder="29" maxLength={2} />
      </div>
      <div>
        <Label htmlFor="tax-inv-prefix">Invoice prefix</Label>
        <Input id="tax-inv-prefix" name="invoicePrefix" defaultValue={initial.invoicePrefix} required />
      </div>
      <div>
        <Label htmlFor="tax-cn-prefix">Credit note prefix</Label>
        <Input id="tax-cn-prefix" name="creditNotePrefix" defaultValue={initial.creditNotePrefix} required />
      </div>
      <div>
        <Label htmlFor="tax-inc">Catalog pricing</Label>
        <select
          id="tax-inc"
          name="pricesIncludeTax"
          defaultValue={initial.pricesIncludeTax ? "true" : "false"}
          className="mt-1 w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900"
        >
          <option value="true">Prices include GST</option>
          <option value="false">Prices exclude GST</option>
        </select>
      </div>
      <label className="sm:col-span-2 flex items-center gap-2 text-sm text-neutral-700">
        <input type="checkbox" name="isCompositionScheme" defaultChecked={initial.isCompositionScheme} className="h-4 w-4" />
        Composition scheme (Bill of Supply, 0% GST)
      </label>
      <div className="sm:col-span-2 flex items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving..." : "Save tax settings"}
        </Button>
        {state.error && <p className="text-xs font-medium text-neutral-900">{state.error}</p>}
        {state.success && <p className="text-xs font-medium text-neutral-900">{state.success}</p>}
      </div>
    </form>
  );
}
