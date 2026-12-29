"use client";

import { useActionState } from "react";
import { updateTaxSettingsAction, type TaxFormState } from "@/lib/actions/tax-actions";
import { DELIVERY_STATES } from "@/lib/gstin";
import { TAX_CHOICES } from "@/lib/gst/tax-rules";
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
    defaultTax: string;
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
        <Label htmlFor="tax-state">State</Label>
        <select id="tax-state" name="stateCode" defaultValue={initial.stateCode} className="mt-1 w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900">
          <option value="">Choose...</option>
          {DELIVERY_STATES.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
        </select>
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
        <Label htmlFor="tax-default">GST rate for products without their own</Label>
        <select id="tax-default" name="defaultTax" defaultValue={initial.defaultTax} className="mt-1 w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900">
          <option value="">Not chosen yet</option>
          {TAX_CHOICES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
        </select>
      </div>
      <p className="text-xs text-neutral-600 sm:col-span-2">
        Your prices include GST. Please let your accountant confirm the rates.
        {!initial.pricesIncludeTax && <strong className="block text-neutral-900">Your store was set to prices without GST. Shoppers cannot order until you check your prices and save this form.</strong>}
      </p>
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
