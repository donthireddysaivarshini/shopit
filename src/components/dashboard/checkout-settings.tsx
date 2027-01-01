"use client";

import { startTransition, useActionState, useTransition, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { addShippingRuleAction, deleteShippingRuleAction, updateAfterSaleSettingsAction, updateCheckoutSettingsAction, type SettingsState } from "@/lib/actions/checkout-settings-actions";
import { formatPaise } from "@/lib/money";

const start: SettingsState = { error: null };

function KeptForm({ action, submit, children }: { action: (state: SettingsState, data: FormData) => Promise<SettingsState>; submit: string; children: ReactNode }) {
  const [state, run, pending] = useActionState(action, start);
  return (
    <form className="grid gap-4 sm:grid-cols-2" onSubmit={(event) => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      startTransition(() => run(data));
    }}>
      {children}
      <div className="flex items-center gap-3 sm:col-span-2">
        <Button type="submit" disabled={pending}>{pending ? "Saving..." : submit}</Button>
        {state.error ? <p role="alert" className="text-sm">{state.error}</p> : <p role="status" className="text-sm">{state.success}</p>}
      </div>
    </form>
  );
}

export function CheckoutSettingsForm({ storeId, values }: { storeId: string; values: { orderPrefix: string; orderNotes: boolean; minOrderInPaise: number; maxPerItem: number } }) {
  return (
    <KeptForm action={updateCheckoutSettingsAction.bind(null, storeId)} submit="Save checkout">
      <div>
        <Label htmlFor="orderPrefix">Order numbers start with</Label>
        <Input id="orderPrefix" name="orderPrefix" defaultValue={values.orderPrefix} required maxLength={7} className="uppercase" />
        <p className="mt-1 text-xs text-neutral-600">For example {values.orderPrefix}10042. Earlier orders keep their number.</p>
      </div>
      <div>
        <Label htmlFor="minOrderRupees">Smallest order (₹)</Label>
        <Input id="minOrderRupees" name="minOrderRupees" type="number" min="0" step="0.01" required defaultValue={values.minOrderInPaise / 100} />
      </div>
      <div>
        <Label htmlFor="maxPerItem">Most of one item in an order</Label>
        <Input id="maxPerItem" name="maxPerItem" type="number" min="1" max="99" required defaultValue={values.maxPerItem} />
      </div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="orderNotes" defaultChecked={values.orderNotes} /> Shoppers can write a note</label>
    </KeptForm>
  );
}

export function AfterSaleSettingsForm({ storeId, values }: { storeId: string; values: { enabled: boolean; windowDays: number; exchangeEnabled: boolean; exchangeWindowDays: number; problemDays: number; conditions: string; shopperCanCancel: boolean } }) {
  const box = "grid gap-3 rounded-xl border border-neutral-200 p-4 sm:col-span-2 sm:grid-cols-2 sm:items-end";
  return (
    <KeptForm action={updateAfterSaleSettingsAction.bind(null, storeId)} submit="Save returns and exchanges">
      <p className="text-sm text-neutral-600 sm:col-span-2">Returns and exchanges are two separate switches. Changes count for new orders; earlier orders keep the terms they were placed with.</p>
      <fieldset className={box}>
        <legend className="px-1 text-sm font-semibold">Returns</legend>
        <label className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" name="returnsEnabled" defaultChecked={values.enabled} /> Shoppers can ask for a return</label>
        <div><Label htmlFor="windowDays">Days after delivery</Label><Input id="windowDays" name="windowDays" type="number" min="1" max="90" required defaultValue={values.windowDays} /></div>
        <p className="text-xs text-neutral-600 sm:col-span-2">A single product can be excluded: open the product, More details, Returns. For many at once, tick them in the product list.</p>
      </fieldset>
      <fieldset className={box}>
        <legend className="px-1 text-sm font-semibold">Exchanges</legend>
        <label className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" name="exchangeEnabled" defaultChecked={values.exchangeEnabled} /> Shoppers can ask for an exchange</label>
        <div><Label htmlFor="exchangeWindowDays">Days after delivery</Label><Input id="exchangeWindowDays" name="exchangeWindowDays" type="number" min="1" max="90" required defaultValue={values.exchangeWindowDays} /></div>
        <p className="text-xs text-neutral-600 sm:col-span-2">The shopper writes the size or colour they want. You approve it and make the new order yourself.</p>
      </fieldset>
      <fieldset className={box}>
        <legend className="px-1 text-sm font-semibold">Damaged, faulty or wrong items</legend>
        <p className="text-sm">Shoppers can always report these, also when returns are off. You look at each report; no money is promised. When returns are on, the time is never shorter than for a return.</p>
        <div><Label htmlFor="problemDays">Days to report after delivery</Label><Input id="problemDays" name="problemDays" type="number" min="1" max="30" required defaultValue={values.problemDays} /></div>
      </fieldset>
      <div className="sm:col-span-2">
        <Label htmlFor="conditions">Your conditions (optional)</Label>
        <textarea id="conditions" name="conditions" rows={3} maxLength={1000} defaultValue={values.conditions} placeholder="For example: unworn, with all labels. Blouse pieces that were cut cannot come back." className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm" />
        <p className="mt-1 text-xs text-neutral-600">Shown on product pages, in the order and in your returns policy.</p>
      </div>
      <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" name="shopperCanCancel" defaultChecked={values.shopperCanCancel} /> Shoppers can cancel until the order is packed</label>
    </KeptForm>
  );
}

export type ShippingRuleRow = { id: string; name: string; minOrderInPaise: number; maxOrderInPaise: number | null; chargeInPaise: number; codAllowed: boolean };

export function ShippingRules({ storeId, rules }: { storeId: string; rules: ShippingRuleRow[] }) {
  const [pending, begin] = useTransition();
  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-sm font-semibold">Charges by order amount</h3>
        <p className="text-sm text-neutral-600">The first rule that fits the order is used, before the free and flat charges above.</p>
      </div>
      <ul className="divide-y divide-neutral-200">
        {rules.map((r) => (
          <li key={r.id} className="flex items-center justify-between gap-4 py-2 text-sm">
            <span>
              <strong>{r.name}</strong>: {formatPaise(r.minOrderInPaise)} {r.maxOrderInPaise === null ? "and more" : `to ${formatPaise(r.maxOrderInPaise)}`}, {r.chargeInPaise === 0 ? "free" : formatPaise(r.chargeInPaise)}{!r.codAllowed && ", no cash on delivery"}
            </span>
            <button type="button" disabled={pending} className="underline" aria-label={`Delete ${r.name}`} onClick={() => confirm(`Delete the rule "${r.name}"?`) && begin(() => deleteShippingRuleAction(storeId, r.id))}>Delete</button>
          </li>
        ))}
      </ul>
      <KeptForm key={rules.length} action={addShippingRuleAction.bind(null, storeId)} submit="Add rule">
        <div className="sm:col-span-2"><Label htmlFor="rule-name">Name</Label><Input id="rule-name" name="name" required maxLength={60} placeholder="Heavy orders" /></div>
        <div><Label htmlFor="rule-min">Orders from (₹)</Label><Input id="rule-min" name="minOrderRupees" type="number" min="0" step="0.01" required defaultValue="0" /></div>
        <div><Label htmlFor="rule-max">Orders up to (₹, optional)</Label><Input id="rule-max" name="maxOrderRupees" type="number" min="0" step="0.01" /></div>
        <div><Label htmlFor="rule-charge">Delivery charge (₹)</Label><Input id="rule-charge" name="chargeRupees" type="number" min="0" step="0.01" required /></div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="codAllowed" defaultChecked /> Cash on delivery allowed</label>
      </KeptForm>
    </div>
  );
}
