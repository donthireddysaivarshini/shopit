"use client";

import { startTransition, useActionState, useState } from "react";
import { createManualOrderAction, type OrderFormState } from "@/lib/actions/order-actions";
import { DELIVERY_STATES } from "@/lib/gstin";
import { choiceRule, defaultChoices, MAX_NOTE, toggleChoice, type ChoiceGroup } from "@/lib/catalog/choices";
import { formatPaise } from "@/lib/money";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";

export type ManualOrderProductOption = {
  id: string;
  name: string;
  priceInPaise: number;
  variants: Array<{ id: string; label: string; priceInPaise: number }>;
  groups: ChoiceGroup[];
};

type Line = { id: number; productId: string; variantId: string; quantity: number; optionIds: string[]; note: string };

const initialState: OrderFormState = { error: null };

export function ManualOrderForm({
  storeId,
  products,
}: {
  storeId: string;
  products: ManualOrderProductOption[];
}) {
  const [lines, setLines] = useState<Line[]>([{ id: 1, productId: products[0]?.id ?? "", variantId: products[0]?.variants[0]?.id ?? "", quantity: 1, optionIds: defaultChoices(products[0]?.groups ?? []), note: "" }]);
  const [payment, setPayment] = useState("COD");
  const [state, formAction, pending] = useActionState(createManualOrderAction.bind(null, storeId), initialState);
  const change = (id: number, next: Partial<Line>) => setLines(lines.map((l) => (l.id === id ? { ...l, ...next } : l)));
  const select = "mt-1 w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900";
  const items = lines.reduce((sum, l) => {
    const product = products.find((p) => p.id === l.productId);
    return sum + (product?.variants.find((v) => v.id === l.variantId)?.priceInPaise ?? product?.priceInPaise ?? 0) * l.quantity + (product?.groups ?? []).flatMap((g) => g.options).reduce((extra, o) => extra + (l.optionIds.includes(o.id) ? o.priceInPaise : 0), 0) * l.quantity;
  }, 0);

  return (
    <form onSubmit={(e) => {
      e.preventDefault(); // a refused order keeps what was typed
      const data = new FormData(e.currentTarget);
      startTransition(() => formAction(data));
    }} className="grid max-w-xl gap-4 rounded-2xl border border-neutral-200 bg-white p-6 shadow-lift sm:grid-cols-2">
      <input type="hidden" name="lines" value={JSON.stringify(lines.map((l) => ({ productId: l.productId, variantId: l.variantId || undefined, quantity: l.quantity, optionIds: l.optionIds, note: l.note })))} />
      <fieldset className="space-y-4 sm:col-span-2">
        <legend className="mb-2 text-sm font-bold">Products</legend>
        {lines.map((line, index) => {
          const product = products.find((p) => p.id === line.productId);
          const n = index + 1;
          return (
            <div key={line.id} className="grid gap-3 border-b border-neutral-200 pb-4 sm:grid-cols-[1fr_1fr_5rem_auto] sm:items-end">
              <div>
                <Label htmlFor={`manual-product-${n}`}>Product {n}</Label>
                <select id={`manual-product-${n}`} value={line.productId} className={select} onChange={(e) => change(line.id, { productId: e.target.value, note: "", optionIds: defaultChoices(products.find((p) => p.id === e.target.value)?.groups ?? []), variantId: products.find((p) => p.id === e.target.value)?.variants[0]?.id ?? "" })}>
                  {products.map((p) => <option key={p.id} value={p.id}>{p.name} ({formatPaise(p.priceInPaise)})</option>)}
                </select>
              </div>
              <div>
                {product && product.variants.length > 0 && (
                  <>
                    <Label htmlFor={`manual-variant-${n}`}>Variant {n}</Label>
                    <select id={`manual-variant-${n}`} value={line.variantId} className={select} onChange={(e) => change(line.id, { variantId: e.target.value })}>
                      {product.variants.map((v) => <option key={v.id} value={v.id}>{v.label} ({formatPaise(v.priceInPaise)})</option>)}
                    </select>
                  </>
                )}
              </div>
              <div><Label htmlFor={`manual-qty-${n}`}>Quantity {n}</Label><Input id={`manual-qty-${n}`} type="number" min={1} max={99} required value={line.quantity} onChange={(e) => change(line.id, { quantity: Math.floor(Number(e.target.value)) })} /></div>
              {lines.length > 1 && <button type="button" className="py-2 text-sm underline" aria-label={`Remove product ${n}`} onClick={() => setLines(lines.filter((l) => l.id !== line.id))}>Remove</button>}
              {product && product.groups.length > 0 && (
                <div className="space-y-2 sm:col-span-4">
                  {product.groups.map((g) => (
                    <fieldset key={g.id}>
                      <legend className="text-xs font-semibold">{g.name} <span className="font-normal text-neutral-600">({choiceRule(g)})</span></legend>
                      <div className="flex flex-wrap gap-x-4">{g.options.filter((o) => o.isAvailable).map((o) => <label key={o.id} className="flex min-h-9 items-center gap-1.5 text-sm"><input type={g.min === 1 && g.max === 1 ? "radio" : "checkbox"} name={`choice-${line.id}-${g.id}`} checked={line.optionIds.includes(o.id)} onChange={() => change(line.id, { optionIds: toggleChoice(g, line.optionIds, o.id) })} /> {o.name}{o.priceInPaise > 0 && ` + ${formatPaise(o.priceInPaise)}`}</label>)}</div>
                    </fieldset>
                  ))}
                  <Input aria-label={`Wish for product ${n}`} value={line.note} maxLength={MAX_NOTE} placeholder="Wish of the customer, such as no onions" onChange={(e) => change(line.id, { note: e.target.value })} />
                </div>
              )}
            </div>
          );
        })}
        <p className="flex items-center justify-between text-sm">
          <button type="button" className="font-semibold underline" disabled={lines.length >= 50} onClick={() => setLines([...lines, { id: Math.max(0, ...lines.map((l) => l.id)) + 1, productId: products[0]?.id ?? "", variantId: products[0]?.variants[0]?.id ?? "", quantity: 1, note: "", optionIds: defaultChoices(products[0]?.groups ?? []) }])}>+ Add another product</button>
          <span>Items: {formatPaise(items)}</span>
        </p>
      </fieldset>
      <div>
        <Label htmlFor="manual-source">Order source</Label>
        <select
          id="manual-source"
          name="source"
          className="mt-1 w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900"
        >
          <option value="WHATSAPP">WhatsApp</option>
          <option value="MANUAL">Phone / Manual</option>
        </select>
      </div>

      <div>
        <Label htmlFor="manual-payment">Payment</Label>
        <select id="manual-payment" name="payment" value={payment} onChange={(e) => setPayment(e.target.value)} className={select}>
          <option value="COD">Cash on delivery</option>
          <option value="PAID">Already paid by bank or UPI</option>
          <option value="LATER">Pays later by bank or UPI</option>
        </select>
      </div>
      {payment === "PAID" && <div className="sm:col-span-2"><Label htmlFor="manual-pay-ref">Bank or UPI reference</Label><Input id="manual-pay-ref" name="paymentReference" required minLength={3} maxLength={100} /></div>}

      <div>
        <Label htmlFor="manual-name">Customer name</Label>
        <Input id="manual-name" name="customerName" required />
      </div>
      <div>
        <Label htmlFor="manual-phone">Phone</Label>
        <Input id="manual-phone" name="customerPhone" type="tel" required />
      </div>
      <div className="sm:col-span-2">
        <Label htmlFor="manual-email">Email</Label>
        <Input id="manual-email" name="customerEmail" type="email" required />
      </div>
      <div className="sm:col-span-2">
        <Label htmlFor="manual-address">Address line</Label>
        <Input id="manual-address" name="addressLine" required />
      </div>
      <div>
        <Label htmlFor="manual-city">City</Label>
        <Input id="manual-city" name="city" required />
      </div>
      <div>
        <Label htmlFor="manual-pincode">Pincode</Label>
        <Input id="manual-pincode" name="pincode" pattern="[0-9]{6}" maxLength={6} required />
      </div>
      <div>
        <Label htmlFor="manual-state">State</Label>
        <select id="manual-state" name="state" required defaultValue="" className="mt-1 w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900">
          <option value="" disabled>Choose...</option>
          {DELIVERY_STATES.map((s) => <option key={s.code} value={s.name}>{s.name}</option>)}
        </select>
      </div>
      <div>
        <Label htmlFor="manual-shipping">Delivery charge (₹)</Label>
        <Input id="manual-shipping" name="shippingRupees" type="number" min="0" step="0.01" defaultValue="0" />
      </div>
      <div>
        <Label htmlFor="manual-discount">Discount (₹)</Label>
        <Input id="manual-discount" name="discountRupees" type="number" min="0" step="0.01" defaultValue="0" />
      </div>
      <div className="sm:col-span-2">
        <Label htmlFor="manual-notes">Notes (optional)</Label>
        <Input id="manual-notes" name="notes" placeholder="Ordered via WhatsApp chat" />
      </div>

      {state.error && <p role="alert" className="sm:col-span-2 text-sm text-neutral-900">{state.error}</p>}
      <div className="sm:col-span-2">
        <Button type="submit" disabled={pending || products.length === 0} className="w-full">
          {pending ? "Creating order..." : "Create manual order"}
        </Button>
      </div>
    </form>
  );
}
