"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { saveOrderingAction, type FoodState } from "@/lib/actions/food-actions";
import { WEEKDAYS, type OrderingSettings } from "@/lib/ordering/hours";

export function OrderingForm({ storeId, value }: { storeId: string; value: OrderingSettings }) {
  const [o, setO] = useState(value);
  const [pincodes, setPincodes] = useState(value.pincodes.join(", "));
  const [state, setState] = useState<FoodState>({ error: null });
  const [pending, begin] = useTransition();
  const set = (change: Partial<OrderingSettings>) => setO((now) => ({ ...now, ...change }));
  const setDay = (day: number, spans: OrderingSettings["hours"][number]) => set({ hours: o.hours.map((h, i) => (i === day ? spans : h)) });
  const fresh = o.mode === "FRESH";
  const time = "h-11 rounded-lg border border-neutral-300 px-2 text-sm";
  return (
    <form className="max-w-2xl space-y-8" onSubmit={(e) => {
      e.preventDefault();
      begin(async () => setState(await saveOrderingAction(storeId, { mode: o.mode, delivery: o.delivery, pickup: o.pickup, hours: o.hours, prepMinutes: o.prepMinutes, daysAhead: o.daysAhead, fssai: o.fssai, pincodes })));
    }}>
      <fieldset className="space-y-2">
        <legend className="mb-1 text-base font-semibold">What do you sell?</legend>
        {([["FRESH", "Food cooked to order", "Restaurant, café, cloud kitchen: opening hours, delivery or pickup, now or at a chosen time."], ["SHIPPED", "Packed food sent as a parcel", "Pickles, coffee, sweets in boxes: orders at any hour, sent by courier."]] as const).map(([mode, title, about]) => (
          <label key={mode} className="flex cursor-pointer gap-3 rounded-xl border border-neutral-300 bg-white p-4 text-sm has-checked:border-neutral-950">
            <input type="radio" name="mode" checked={o.mode === mode} onChange={() => set({ mode })} className="mt-1" /><span><strong className="block">{title}</strong>{about}</span>
          </label>
        ))}
      </fieldset>
      {fresh && (
        <>
          <fieldset className="space-y-2">
            <legend className="mb-1 text-base font-semibold">How do customers get it?</legend>
            <label className="flex min-h-9 items-center gap-3 text-sm"><input type="checkbox" checked={o.delivery} onChange={(e) => set({ delivery: e.target.checked })} /> We deliver</label>
            <label className="flex min-h-9 items-center gap-3 text-sm"><input type="checkbox" checked={o.pickup} onChange={(e) => set({ pickup: e.target.checked })} /> Customers collect it at our address</label>
            {o.delivery && (
              <div className="pt-2">
                <Label htmlFor="pincodes">Pincodes you deliver to</Label>
                <textarea id="pincodes" rows={2} value={pincodes} onChange={(e) => setPincodes(e.target.value)} placeholder="500033, 500034" className="w-full rounded-xl border border-neutral-300 px-3 py-2.5 text-sm" />
                <p className="mt-1 text-xs text-neutral-600">Leave it empty to accept every pincode. Delivery charges are under Settings, Shipping.</p>
              </div>
            )}
          </fieldset>
          <fieldset className="space-y-3">
            <legend className="mb-1 text-base font-semibold">Opening hours</legend>
            {WEEKDAYS.map((day, i) => (
              <div key={day} className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
                <label className="flex w-32 items-center gap-2"><input type="checkbox" checked={o.hours[i].length > 0} onChange={(e) => setDay(i, e.target.checked ? [{ from: "11:00", to: "22:00" }] : [])} /> {day}</label>
                {o.hours[i].length === 0 ? <span className="text-neutral-600">Closed</span> : o.hours[i].map((span, n) => (
                  <span key={n} className="flex items-center gap-2">
                    <input type="time" required aria-label={`${day}, opens`} value={span.from} className={time} onChange={(e) => setDay(i, o.hours[i].map((s, k) => (k === n ? { ...s, from: e.target.value } : s)))} /> to
                    <input type="time" required aria-label={`${day}, closes`} value={span.to} className={time} onChange={(e) => setDay(i, o.hours[i].map((s, k) => (k === n ? { ...s, to: e.target.value } : s)))} />
                    {n > 0 && <button type="button" className="min-h-11 underline" onClick={() => setDay(i, o.hours[i].filter((_, k) => k !== n))}>Remove</button>}
                  </span>
                ))}
                {o.hours[i].length === 1 && <button type="button" className="min-h-11 text-xs underline" aria-label={`Add a second opening on ${day}`} onClick={() => setDay(i, [...o.hours[i], { from: "18:00", to: "23:00" }])}>Break in between</button>}
              </div>
            ))}
            <button type="button" className="min-h-11 text-sm underline underline-offset-4" onClick={() => set({ hours: o.hours.map(() => structuredClone(o.hours[0])) })}>Use Monday&apos;s hours for every day</button>
            <p className="text-xs text-neutral-600">A closing time after midnight is fine: 18:00 to 02:00 ends the next morning.</p>
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-2">
            <div><Label htmlFor="prep">Minutes to prepare an order</Label><Input id="prep" type="number" min={5} max={240} required value={o.prepMinutes} onChange={(e) => set({ prepMinutes: Number(e.target.value) })} /></div>
            <div>
              <Label htmlFor="ahead">Orders for later</Label>
              <select id="ahead" value={o.daysAhead} onChange={(e) => set({ daysAhead: Number(e.target.value) })} className="h-11 w-full rounded-xl border border-neutral-300 px-3 text-sm">
                <option value={0}>No, only as soon as possible</option>{[1, 2, 3, 7].map((d) => <option key={d} value={d}>{d === 1 ? "Today and tomorrow" : `Up to ${d} days ahead`}</option>)}
              </select>
            </div>
          </div>
        </>
      )}
      <div>
        <Label htmlFor="fssai">FSSAI licence number</Label>
        <Input id="fssai" inputMode="numeric" maxLength={14} value={o.fssai} onChange={(e) => set({ fssai: e.target.value.replace(/\D/g, "") })} className="max-w-xs" />
        <p className="mt-1 text-xs text-neutral-600">Food businesses in India have to show it online and on every bill. It appears at the bottom of your shop and on invoices.</p>
      </div>
      <div className="flex items-center gap-4"><Button type="submit" disabled={pending}>{pending ? "Saving..." : "Save"}</Button>{state.error ? <p role="alert" className="text-sm font-medium">{state.error}</p> : <p role="status" className="text-sm">{state.success}</p>}</div>
    </form>
  );
}
