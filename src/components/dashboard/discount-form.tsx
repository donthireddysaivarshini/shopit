"use client";

import Link from "next/link";
import { startTransition, useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { saveDiscountAction, type FormState } from "@/lib/actions/discount-actions";

type Choice = { id: string; name: string };
export type DiscountFormValues = {
  code: string; title: string; type: "PERCENT" | "FIXED" | "FREE_SHIPPING"; value: string; isAutomatic: boolean; minOrderRupees: string; maxDiscountRupees: string; usageLimitTotal: string; usageLimitPerCustomer: string;
  appliesTo: "ALL" | "PRODUCTS" | "COLLECTIONS"; customerEligibility: "EVERYONE" | "SIGNED_IN" | "FIRST_ORDER"; startsAt: string; expiresAt: string; targetIds: string[]; codeLocked: boolean;
};
const initialState: FormState = { error: null };
const select = "w-full rounded-lg border border-neutral-300 bg-white px-3 py-2.5 text-sm text-neutral-900 focus:border-black focus:outline-none focus:ring-1 focus:ring-black";

export function DiscountForm({ storeId, discountId = null, values, products, collections }: { storeId: string; discountId?: string | null; values: DiscountFormValues; products: Choice[]; collections: Choice[] }) {
  const [state, run, pending] = useActionState(saveDiscountAction.bind(null, storeId, discountId), initialState);
  const [type, setType] = useState(values.type);
  const [scope, setScope] = useState(values.appliesTo);
  const picked = (name: string, choices: Choice[]) => (
    <fieldset className="sm:col-span-2">
      <legend className="mb-1 text-sm font-medium">Which {name === "productIds" ? "products" : "collections"}</legend>
      <div className="max-h-56 space-y-1 overflow-y-auto rounded-lg border border-neutral-300 p-3">
        {choices.length === 0 && <p className="text-sm text-neutral-600">There are none yet.</p>}
        {choices.map((c) => (
          <label key={c.id} className="flex items-center gap-2 text-sm"><input type="checkbox" name={name} value={c.id} defaultChecked={values.targetIds.includes(c.id)} /> {c.name}</label>
        ))}
      </div>
    </fieldset>
  );
  return (
    <form
      className="grid gap-4 rounded-2xl border border-neutral-200 bg-white p-5 sm:grid-cols-2"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        startTransition(() => run(data));
      }}
    >
      <div>
        <Label htmlFor="code">Code</Label>
        <Input id="code" name="code" required defaultValue={values.code} readOnly={values.codeLocked} maxLength={30} placeholder="WELCOME10" className="uppercase" />
        {values.codeLocked && <p className="mt-1 text-xs text-neutral-600">Used already, so it cannot be renamed.</p>}
      </div>
      <div>
        <Label htmlFor="title">Name shoppers see (optional)</Label>
        <Input id="title" name="title" defaultValue={values.title} maxLength={80} placeholder="Welcome offer" />
      </div>
      <div>
        <Label htmlFor="type">Type</Label>
        <select id="type" name="type" value={type} onChange={(e) => setType(e.target.value as typeof type)} className={select}>
          <option value="PERCENT">Percent off</option>
          <option value="FIXED">Fixed amount off</option>
          <option value="FREE_SHIPPING">Free delivery</option>
        </select>
      </div>
      {type !== "FREE_SHIPPING" && (
        <div>
          <Label htmlFor="value">{type === "PERCENT" ? "Percent (1-100)" : "Amount (₹)"}</Label>
          <Input id="value" name="value" type="number" min={type === "PERCENT" ? 1 : 0.01} max={type === "PERCENT" ? 100 : undefined} step={type === "PERCENT" ? 1 : 0.01} required defaultValue={values.value} />
        </div>
      )}
      {type === "PERCENT" && (
        <div>
          <Label htmlFor="maxDiscountRupees">Highest discount in ₹ (optional)</Label>
          <Input id="maxDiscountRupees" name="maxDiscountRupees" type="number" min="0" step="0.01" defaultValue={values.maxDiscountRupees} />
        </div>
      )}
      <div>
        <Label htmlFor="minOrderRupees">Smallest order in ₹ (optional)</Label>
        <Input id="minOrderRupees" name="minOrderRupees" type="number" min="0" step="0.01" defaultValue={values.minOrderRupees} />
      </div>
      <div>
        <Label htmlFor="appliesTo">Applies to</Label>
        <select id="appliesTo" name="appliesTo" value={scope} onChange={(e) => setScope(e.target.value as typeof scope)} className={select}>
          <option value="ALL">Everything</option>
          <option value="PRODUCTS">Chosen products</option>
          <option value="COLLECTIONS">Chosen collections</option>
        </select>
      </div>
      <div>
        <Label htmlFor="customerEligibility">Who can use it</Label>
        <select id="customerEligibility" name="customerEligibility" defaultValue={values.customerEligibility} className={select}>
          <option value="EVERYONE">Everyone</option>
          <option value="SIGNED_IN">Customers with an account</option>
          <option value="FIRST_ORDER">First order only</option>
        </select>
      </div>
      {scope === "PRODUCTS" && picked("productIds", products)}
      {scope === "COLLECTIONS" && picked("collectionIds", collections)}
      <div>
        <Label htmlFor="usageLimitTotal">Uses in total (optional)</Label>
        <Input id="usageLimitTotal" name="usageLimitTotal" type="number" min="1" step="1" defaultValue={values.usageLimitTotal} />
      </div>
      <div>
        <Label htmlFor="usageLimitPerCustomer">Uses per customer (optional)</Label>
        <Input id="usageLimitPerCustomer" name="usageLimitPerCustomer" type="number" min="1" step="1" defaultValue={values.usageLimitPerCustomer} />
      </div>
      <div>
        <Label htmlFor="startsAt">First day (optional)</Label>
        <Input id="startsAt" name="startsAt" type="date" defaultValue={values.startsAt} />
      </div>
      <div>
        <Label htmlFor="expiresAt">Last day (optional)</Label>
        <Input id="expiresAt" name="expiresAt" type="date" defaultValue={values.expiresAt} />
      </div>
      <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" name="isAutomatic" defaultChecked={values.isAutomatic} /> Give it automatically, without a code. An order gets only one discount: the best one.</label>
      <p role="alert" className="text-sm sm:col-span-2">{state.error}</p>
      <div className="flex items-center gap-4 sm:col-span-2">
        <Button type="submit" disabled={pending}>{pending ? "Saving..." : discountId ? "Save discount" : "Create discount"}</Button>
        {discountId && <Link href={`/dashboard/stores/${storeId}/discounts`} className="text-sm underline">Cancel</Link>}
      </div>
    </form>
  );
}
