"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { InstantCheckbox } from "@/components/dashboard/instant-checkbox";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { deleteChoiceGroupAction, saveChoiceGroupAction, setOptionAvailableAction } from "@/lib/actions/food-actions";
import { choiceRule } from "@/lib/catalog/choices";
import { formatPaise } from "@/lib/money";

export type GroupRow = { id: string; name: string; min: number; max: number; productIds: string[]; options: { id: string; name: string; priceInPaise: number; isDefault: boolean; isAvailable: boolean }[] };
type Option = { key: string; id?: string; name: string; price: string; isDefault: boolean; isAvailable: boolean };
type Draft = { id?: string; name: string; min: string; max: string; options: Option[]; productIds: string[] };

/** Starting points, so nobody has to think about minimum and maximum. */
const EXAMPLES: { label: string; draft: Omit<Draft, "productIds"> }[] = [
  { label: "Choose one (crust, milk)", draft: { name: "Crust", min: "1", max: "1", options: [["Thin crust", "0", true], ["Cheese burst", "99", false]].map(([name, price, isDefault], i) => ({ key: `a${i}`, name: String(name), price: String(price), isDefault: Boolean(isDefault), isAvailable: true })) } },
  { label: "Add extras (toppings)", draft: { name: "Extra toppings", min: "0", max: "5", options: [["Extra cheese", "60"], ["Olives", "40"]].map(([name, price], i) => ({ key: `b${i}`, name, price, isDefault: false, isAvailable: true })) } },
  { label: "Meal deal (choose a drink)", draft: { name: "Your drink", min: "1", max: "1", options: [["Lime soda", "0"], ["Mango shake", "49"]].map(([name, price], i) => ({ key: `c${i}`, name, price, isDefault: i === 0, isAvailable: true })) } },
];
let next = 0;

function GroupForm({ storeId, start, dishes, onDone }: { storeId: string; start: Draft; dishes: { id: string; name: string }[]; onDone: () => void }) {
  const [draft, setDraft] = useState(start);
  const [error, setError] = useState<string | null>(null);
  const [pending, begin] = useTransition();
  const set = (change: Partial<Draft>) => setDraft((d) => ({ ...d, ...change }));
  const setOption = (key: string, change: Partial<Option>) => set({ options: draft.options.map((o) => (o.key === key ? { ...o, ...change } : o)) });
  const move = (i: number, by: number) => {
    const options = [...draft.options];
    [options[i], options[i + by]] = [options[i + by], options[i]];
    set({ options });
  };
  return (
    <form className="space-y-5 rounded-2xl border border-neutral-300 bg-white p-5" onSubmit={(e) => {
      e.preventDefault();
      begin(async () => {
        const result = await saveChoiceGroupAction(storeId, { id: draft.id, name: draft.name, min: Number(draft.min), max: Number(draft.max), productIds: draft.productIds, options: draft.options.map((o) => ({ id: o.id, name: o.name, priceRupees: Number(o.price || 0), isDefault: o.isDefault, isAvailable: o.isAvailable })) });
        setError(result.error);
        if (!result.error) onDone();
      });
    }}>
      <div className="grid gap-4 sm:grid-cols-[2fr_1fr_1fr]">
        <div><Label htmlFor="group-name">What does the customer choose?</Label><Input id="group-name" value={draft.name} maxLength={60} required onChange={(e) => set({ name: e.target.value })} /></div>
        <div><Label htmlFor="group-min">At least</Label><Input id="group-min" type="number" min={0} max={20} required value={draft.min} onChange={(e) => set({ min: e.target.value })} /></div>
        <div><Label htmlFor="group-max">At most</Label><Input id="group-max" type="number" min={1} max={20} required value={draft.max} onChange={(e) => set({ max: e.target.value })} /></div>
      </div>
      <p className="text-sm text-neutral-600">Customers read: {choiceRule({ min: Number(draft.min), max: Number(draft.max) })}.</p>
      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm font-medium">Options, with what each costs extra</legend>
        {draft.options.map((o, i) => (
          <div key={o.key} className="flex flex-wrap items-center gap-2">
            <Input aria-label={`Name of option ${i + 1}`} value={o.name} maxLength={60} required className="min-w-40 flex-1" onChange={(e) => setOption(o.key, { name: e.target.value })} />
            <Input aria-label={`Extra price of ${o.name || `option ${i + 1}`} in rupees`} type="number" min={0} step="0.01" value={o.price} className="w-24" onChange={(e) => setOption(o.key, { price: e.target.value })} />
            <label className="flex min-h-11 items-center gap-1.5 text-xs"><input type="checkbox" checked={o.isDefault} onChange={(e) => setOption(o.key, { isDefault: e.target.checked })} /> Chosen first</label>
            <button type="button" aria-label={`Move ${o.name || "option"} up`} disabled={i === 0} className="h-11 w-9 disabled:opacity-30" onClick={() => move(i, -1)}>↑</button>
            <button type="button" aria-label={`Move ${o.name || "option"} down`} disabled={i === draft.options.length - 1} className="h-11 w-9 disabled:opacity-30" onClick={() => move(i, 1)}>↓</button>
            <button type="button" className="min-h-11 text-xs underline" aria-label={`Remove ${o.name || "option"}`} onClick={() => set({ options: draft.options.filter((x) => x.key !== o.key) })}>Remove</button>
          </div>
        ))}
        <button type="button" className="min-h-11 text-sm underline underline-offset-4" onClick={() => set({ options: [...draft.options, { key: `n${next++}`, name: "", price: "0", isDefault: false, isAvailable: true }] })}>Add an option</button>
      </fieldset>
      <fieldset>
        <legend className="mb-1 text-sm font-medium">Dishes that offer it</legend>
        {dishes.length === 0 ? <p className="text-sm">Add a dish first. You can also choose it in the dish later.</p> : (
          <div className="grid max-h-60 gap-x-4 overflow-y-auto rounded-lg border border-neutral-200 p-3 sm:grid-cols-2">
            {dishes.map((d) => <label key={d.id} className="flex min-h-9 items-center gap-2 text-sm"><input type="checkbox" checked={draft.productIds.includes(d.id)} onChange={(e) => set({ productIds: e.target.checked ? [...draft.productIds, d.id] : draft.productIds.filter((id) => id !== d.id) })} /> {d.name}</label>)}
          </div>
        )}
      </fieldset>
      {error && <p role="alert" className="text-sm font-medium">{error}</p>}
      <div className="flex gap-3"><Button type="submit" disabled={pending}>{pending ? "Saving..." : "Save choice"}</Button><button type="button" className="min-h-11 px-3 text-sm underline" onClick={onDone}>Cancel</button></div>
    </form>
  );
}

export function ChoiceGroups({ storeId, groups, dishes, canWrite }: { storeId: string; groups: GroupRow[]; dishes: { id: string; name: string }[]; canWrite: boolean }) {
  const router = useRouter();
  const [editing, setEditing] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, begin] = useTransition();
  const run = (work: () => Promise<{ error: string | null }>) => begin(async () => {
    setError((await work()).error);
    router.refresh();
  });
  const close = () => {
    setEditing(null);
    router.refresh();
  };
  if (editing) return <GroupForm storeId={storeId} start={editing} dishes={dishes} onDone={close} />;
  return (
    <div className="space-y-5">
      {error && <p role="alert" className="text-sm">{error}</p>}
      {canWrite && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium">New choice:</span>
          {EXAMPLES.map((x) => <button key={x.label} type="button" className="min-h-11 rounded-lg border border-neutral-300 bg-white px-4 text-sm hover:border-neutral-900" onClick={() => setEditing({ ...structuredClone(x.draft), productIds: [] })}>{x.label}</button>)}
        </div>
      )}
      {groups.length === 0 && <p className="text-sm">No choices yet. Start with one of the examples and change it.</p>}
      <ul className="space-y-4">
        {groups.map((g) => (
          <li key={g.id} className="rounded-2xl border border-neutral-200 bg-white p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h2 className="font-semibold">{g.name} <span className="text-sm font-normal text-neutral-600">{choiceRule(g)}, in {g.productIds.length} {g.productIds.length === 1 ? "dish" : "dishes"}</span></h2>
              {canWrite && (
                <span className="flex gap-4 text-sm">
                  <button type="button" className="min-h-9 underline" aria-label={`Change ${g.name}`} onClick={() => setEditing({ id: g.id, name: g.name, min: String(g.min), max: String(g.max), productIds: g.productIds, options: g.options.map((o) => ({ key: o.id, id: o.id, name: o.name, price: String(o.priceInPaise / 100), isDefault: o.isDefault, isAvailable: o.isAvailable })) })}>Change</button>
                  <button type="button" className="min-h-9 underline" aria-label={`Delete ${g.name}`} disabled={pending} onClick={() => confirm(`Delete "${g.name}"? ${g.productIds.length} dishes stop offering it.`) && run(() => deleteChoiceGroupAction(storeId, g.id))}>Delete</button>
                </span>
              )}
            </div>
            <ul className="mt-3 grid gap-x-6 sm:grid-cols-2">
              {g.options.map((o) => (
                <li key={o.id} className="flex min-h-10 items-center justify-between gap-3 border-t border-neutral-100 text-sm">
                  <span className={o.isAvailable ? "" : "line-through opacity-60"}>{o.name}{o.priceInPaise > 0 && `, + ${formatPaise(o.priceInPaise)}`}</span>
                  <InstantCheckbox checked={o.isAvailable} disabled={!canWrite} className="flex items-center gap-2 text-xs" save={(on) => setOptionAvailableAction(storeId, o.id, on)} onError={setError}>Available<span className="sr-only"> for {o.name}</span></InstantCheckbox>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </div>
  );
}
